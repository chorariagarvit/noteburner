import { useEffect, useState } from 'react';
import { fetchMySeal } from './sealApi';

/**
 * The design with a seal of the sender's own filled in: the design code only carries the seal's id, so its outline comes
 * from the signed-in sender's account. Until it is known (or if it cannot be fetched) the flame stands in.
 * Used by the stamped envelope on the success page and the small preview in the create form.
 */
export default function useOwnSealPath(chosen) {
  const [ownPath, setOwnPath] = useState(null);
  useEffect(() => {
    if (chosen.seal !== 'own' || chosen.sealPath) return;
    fetchMySeal().then((r) => { if (r.seal?.id === chosen.sealId) setOwnPath(r.seal.pathD); }).catch(() => { /* the flame stands in */ });
  }, [chosen.seal, chosen.sealId, chosen.sealPath]);
  return ownPath ? { ...chosen, sealPath: ownPath } : chosen;
}
