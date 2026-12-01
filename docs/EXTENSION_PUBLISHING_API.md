# Publishing the extension with the store APIs

Both stores let you upload and submit a new extension version from the command line, so a release does not need the web dashboards.
This guide sets up the long-lived credentials once and then shows each release step. It contains no secrets: every value below is a
placeholder, and the real files stay outside the repository.

| Store | Credential | Package to upload | Review |
|-------|------------|-------------------|--------|
| Chrome Web Store (API v2) | A Google Cloud **service account** and its JSON key | The signed **`.crx`** (a plain zip is refused, see below) | Google reviews every submission |
| Firefox Add-ons (AMO API v5) | An **API key** pair: a JWT issuer and a JWT secret | The **zip** from `build.sh` | Mozilla reviews every version |

Neither API can create a brand-new listing: the first version of an extension is uploaded in the dashboard by hand, and its store
listing and privacy tabs are filled in there. After that, every update can go through the API.

## Where the credentials live

Keep them **outside the repository**, in a folder next to it that only you can read:

```
noteburner-keys/                     (chmod 700)
├── noteburner-private-key.pem       the Chrome verified-upload signing key (see extension/CHROME_WEB_STORE_SIGNING.md)
├── <project>-<key id>.json          the Google service-account key (Chrome)
├── mozilla-token                    the AMO issuer and secret (Firefox)
└── chrome.txt                       publisher ID and extension ID (not secret)
```

Every file is `chmod 600`. Never commit, paste into a chat or log any of them. `*.pem` is git-ignored; the packages `build.sh`
writes never contain a key.

## Release steps in short

1. Bump the version in **both** manifests and in the docs (`npm run test:release` checks they agree), merge, then:
2. `NOTEBURNER_KEY=../noteburner-keys/noteburner-private-key.pem ./extension/build.sh` writes `noteburner-extension.zip`, `noteburner-extension.crx` and `noteburner-firefox.zip` to the repository root.
3. Chrome: upload the `.crx`, wait for the upload to succeed, then publish (submits it for review).
4. Firefox: upload the zip, wait until it validates, then create the version.
5. Check each store's status. Users keep the old version until a store approves the new one.

## Chrome Web Store

### One-time setup

1. **Pick the Google Cloud project** (`console.cloud.google.com`) and enable the **Chrome Web Store API** there (search for it in the top bar).
2. **Create a service account** at `console.cloud.google.com/iam-admin/serviceaccounts`. Name it for its job, for example `noteburner-webstore-publisher`.
   It needs **no IAM roles**: its authority comes from the store, not from the project.
3. **Link it to your store publisher.** In the Chrome Web Store Developer Dashboard open **Account** and add the service account's email
   (`<name>@<project>.iam.gserviceaccount.com`). Only **one** service account can be linked to a publisher. Linking it gives it authority
   over the items your publisher owns, so treat its key like a store password.
4. **Create the key.** Open the service account, then **Keys → Add key → Create new key → JSON**, and save the file in `noteburner-keys/`.
   This is the long-lived credential. If your organization blocks key creation (policy `iam.disableServiceAccountKeyCreation`), use
   impersonation instead: `gcloud auth print-access-token --impersonate-service-account=<email> --scopes=https://www.googleapis.com/auth/chromewebstore`
   (needs the Service Account Token Creator role on the account).
5. **Find the IDs.** The **publisher ID** is in the dashboard under **Publisher → Settings**. The **item ID** is the extension's
   32-character ID, shown on the item's **Package** tab (it is also the ID in its store URL).

### Get an access token

The key never leaves your machine. You sign a short JWT with it and exchange that for a one-hour access token. The scope is
`https://www.googleapis.com/auth/chromewebstore`. With only `python3` and `openssl`:

```python
# chrome_token.py  usage: python3 chrome_token.py path/to/service-account-key.json   (prints an access token)
import base64, json, os, subprocess, sys, tempfile, time, urllib.parse, urllib.request

key = json.load(open(sys.argv[1]))
b64 = lambda raw: base64.urlsafe_b64encode(raw).rstrip(b"=")
now = int(time.time())
header = b64(json.dumps({"alg": "RS256", "typ": "JWT", "kid": key["private_key_id"]}).encode())
claims = b64(json.dumps({"iss": key["client_email"], "scope": "https://www.googleapis.com/auth/chromewebstore",
                         "aud": key["token_uri"], "iat": now, "exp": now + 3600}).encode())
message = header + b"." + claims
fd, pem = tempfile.mkstemp()
os.write(fd, key["private_key"].encode()); os.close(fd)
try:
    signature = subprocess.run(["openssl", "dgst", "-sha256", "-sign", pem], input=message, capture_output=True, check=True).stdout
finally:
    os.remove(pem)
form = urllib.parse.urlencode({"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                               "assertion": (message + b"." + b64(signature)).decode()}).encode()
print(json.load(urllib.request.urlopen(urllib.request.Request(key["token_uri"], data=form)))["access_token"])
```

### Upload, submit and check

```bash
PUB=<publisher id>; ITEM=<extension id>
TOKEN=$(python3 chrome_token.py ../noteburner-keys/<service-account-key>.json)
BASE=https://chromewebstore.googleapis.com

# 1. Upload the signed package. Use the /upload/ address and send the .crx with these two headers.
curl -s -H "Authorization: Bearer $TOKEN" -H "X-Goog-Upload-Protocol: raw" -H "X-Goog-Upload-File-Name: noteburner-extension.crx" \
  -X POST -T noteburner-extension.crx "$BASE/upload/v2/publishers/$PUB/items/$ITEM:upload"
#    -> {"crxVersion": "...", "uploadState": "SUCCEEDED"}; if it says IN_PROGRESS, repeat step 3 until it does not

# 2. Submit it for review. The version in the manifest must be higher than the published one.
curl -s -H "Authorization: Bearer $TOKEN" -X POST "$BASE/v2/publishers/$PUB/items/$ITEM:publish"
#    -> {"state": "PENDING_REVIEW"}

# 3. Check the status: "publishedItemRevisionStatus" is what users have, "submittedItemRevisionStatus" is what is in review.
curl -s -H "Authorization: Bearer $TOKEN" "$BASE/v2/publishers/$PUB/items/$ITEM:fetchStatus"

# Take a submission back while it is still in review:
curl -s -H "Authorization: Bearer $TOKEN" -X POST "$BASE/v2/publishers/$PUB/items/$ITEM:cancelSubmission"
```

Uploading without publishing leaves a draft in the dashboard, which is harmless. Publishing always uses the visibility you set in the
dashboard; if you change the visibility by hand, publish once by hand before using the API again.

### Chrome troubleshooting

| Message | Cause and fix |
|---------|---------------|
| `PKG_MUST_UPDATE_AS_CRX` ("You must update your item with a crx package") | The item uses verified uploads. Upload the signed `.crx` with the two headers above, never the zip. |
| The upload fails after a version message | The manifest version must be higher than the published one. |
| `403` / `PERMISSION_DENIED` | The service account is not linked in the dashboard's Account section, or the Chrome Web Store API is not enabled in the project. |
| `401` | The access token expired (they last one hour) or the scope is missing. Mint a new one. |
| Key creation is blocked | An organization policy forbids service-account keys. Use impersonation (see setup step 4). |

## Firefox Add-ons (AMO)

### One-time setup

1. Sign in at `addons.mozilla.org` as the add-on's owner and open **Developer Hub → Manage API Keys**
   (`addons.mozilla.org/developers/addon/api/key/`). Generate credentials. You get a **JWT issuer** (looks like `user:12345:67`) and a
   **JWT secret**; the secret is shown **once**, so save both in `noteburner-keys/mozilla-token` straight away.
2. The add-on ID is in `extension/manifest.firefox.json` (`browser_specific_settings.gecko.id`).

### Authenticate, upload and submit

Every request carries `Authorization: JWT <token>`, where the token is HS256-signed with the secret and lives for at most 5 minutes
(claims `iss` = the issuer, `jti` = a fresh random id, `iat`, `exp`). Make a new one for each call. The version is created in two
steps: upload the file, then attach it to the add-on.

```python
# amo_publish.py  usage: python3 amo_publish.py noteburner-firefox.zip <issuer> <secret> <addon id>
import base64, hashlib, hmac, json, sys, time, urllib.request, uuid

zip_path, issuer, secret, addon = sys.argv[1:5]
API = "https://addons.mozilla.org/api/v5/addons"
b64 = lambda raw: base64.urlsafe_b64encode(raw).rstrip(b"=")

def token():
    now = int(time.time())
    head = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    body = b64(json.dumps({"iss": issuer, "jti": str(uuid.uuid4()), "iat": now, "exp": now + 60}).encode())
    return (head + b"." + body + b"." + b64(hmac.new(secret.encode(), head + b"." + body, hashlib.sha256).digest())).decode()

def call(method, url, data=None, headers=None):
    request = urllib.request.Request(url, data=data, method=method, headers={"Authorization": "JWT " + token(), **(headers or {})})
    return json.load(urllib.request.urlopen(request, timeout=60))

# 1. upload the zip to the listed channel
boundary = uuid.uuid4().hex
form = (f'--{boundary}\r\nContent-Disposition: form-data; name="channel"\r\n\r\nlisted\r\n'
        f'--{boundary}\r\nContent-Disposition: form-data; name="upload"; filename="addon.zip"\r\nContent-Type: application/zip\r\n\r\n').encode() \
       + open(zip_path, "rb").read() + f"\r\n--{boundary}--\r\n".encode()
upload = call("POST", API + "/upload/", form, {"Content-Type": "multipart/form-data; boundary=" + boundary})

# 2. wait until Mozilla has checked it
while not upload.get("processed"):
    time.sleep(4)
    upload = call("GET", f"{API}/upload/{upload['uuid']}/")
if not upload.get("valid"):
    sys.exit(json.dumps(upload.get("validation"), indent=1))

# 3. create the version; it then waits in Mozilla's review queue
version = call("POST", f"{API}/addon/{addon}/versions/", json.dumps({"upload": upload["uuid"]}).encode(), {"Content-Type": "application/json"})
print(version["version"], version["channel"], version["file"]["status"])   # e.g. 1.17.2 listed unreviewed
```

To look at the add-on's versions and their review state: `GET /api/v5/addons/addon/<addon id>/versions/` with the same header. A version
becomes public when its file status turns to `public`.

### Firefox troubleshooting

| Message | Cause and fix |
|---------|---------------|
| An error saying the version already exists | AMO never accepts a version number it has seen. Raise the version in both manifests. |
| `401` / `Signature verification failed` | The token expired (use 60 seconds), the issuer or secret is wrong, or the clock is off. |
| Validation errors in the upload | Read the `validation` object the upload returns; fix the manifest or the package and upload again. |
| `403` | The API key belongs to an account that does not own the add-on. |

## Keeping the credentials safe

- **Both are long-lived.** The Google key and the AMO secret do not expire on their own, so protect them like passwords: `chmod 600`, outside the repository, never in a chat, a log or a CI variable you cannot audit.
- **Rotate** when someone who had access leaves, or at least yearly. Chrome: create a new key for the service account, check that a status call works with it, then **delete the old key** in the console (Keys). Firefox: generate new credentials on the API keys page, which retires the old pair.
- **If one leaks**, delete the key (Chrome) or regenerate the credentials (Firefox) first, then look at each store's dashboard for versions you did not submit and cancel them.
- A leaked **Chrome verified-upload key** is a different problem; see [extension/CHROME_WEB_STORE_SIGNING.md](../extension/CHROME_WEB_STORE_SIGNING.md).

See also: [extension/PUBLISHING.md](../extension/PUBLISHING.md) (store listing text, screenshots, privacy policy) and
[extension/CHROME_WEB_STORE_SIGNING.md](../extension/CHROME_WEB_STORE_SIGNING.md) (the signing key behind the `.crx`).
