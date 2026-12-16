import { Fragment, lazy, Suspense, useContext, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Flame } from 'lucide-react';
import './studio.css';
import StampLayer from '../src/envelope/StampLayer';
import EnvelopeScene from '../src/envelope/EnvelopeScene';
import ColourWheel from './ColourWheel';
import OwnSeal from './OwnSeal';
import useSampleFiles from './useSampleFiles';
import { fetchMySeal } from '../src/envelope/sealApi';
import { PAPERS, PATTERNS, GLYPHS, FONTS, DEFAULT_DESIGN, DEFAULT_CUSTOM_PAPER, parseCode, toCode, paperColour, textOn } from '../src/envelope/choices';
import { sendDesign } from '../src/envelope/handoff';
import { useI18n } from '../src/contexts/I18nContext';
import { ThemeContext } from '../src/contexts/ThemeContext';
import LanguageSwitcher from '../src/components/LanguageSwitcher';

const STEPS = ['paper', 'pattern', 'seal', 'letter', 'files'];
const PagePager = lazy(() => import('../src/envelope/PagePager'));
const HERO_PAPERS = ['kraft', 'cream', 'blush', 'sky', 'mint', 'lilac', 'sun', 'aqua', 'coral', 'forest', 'midnight', 'charcoal'];
const SCHEMES = ['system', 'light', 'dark'];

/** A radio that looks like a swatch: the input is hidden but real, so the keyboard and screen readers work. */
function Choice({ name, value, checked, onChange, onClick, label, children, className = '' }) {
  return (
    <label className="cursor-pointer">
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} onClick={onClick} className="peer sr-only" aria-label={label} />
      <span className={`flex min-h-11 min-w-11 items-center justify-center rounded-xl border-2 border-gray-300 text-xs font-semibold text-gray-800 peer-checked:border-primary-600 peer-checked:ring-2 peer-checked:ring-primary-600/40 peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary-600 dark:border-gray-600 dark:text-gray-100 ${className}`}>
        {children}
      </span>
    </label>
  );
}

function GlyphIcon({ id, letter, path }) {
  // the letter is drawn like the other seals' icons (the same size and red), so the button reads as one of them and follows the letter chosen
  if (id === 'initial') return <svg viewBox="0 0 100 100" aria-hidden="true" className="mr-1.5 h-6 w-6 fill-[#b3261e]"><text x="50" y="72" textAnchor="middle" fontFamily="Georgia,serif" fontWeight="700" fontSize="66">{letter}</text></svg>;
  return <svg viewBox="0 0 100 100" aria-hidden="true" className="mr-1.5 h-6 w-6 fill-[#b3261e]"><path fillRule="evenodd" d={id === 'own' ? path : GLYPHS[id]} /></svg>;
}

export default function Studio() {
  const { t } = useI18n();
  const { scheme, setScheme } = useContext(ThemeContext);
  const [design, setDesign] = useState(() => parseCode(decodeURIComponent(globalThis.location.hash.slice(1))) ?? { ...DEFAULT_DESIGN });
  const [started, setStarted] = useState(() => globalThis.location.hash.length > 1 && parseCode(decodeURIComponent(globalThis.location.hash.slice(1))) !== null);
  const [step, setStep] = useState('paper');
  const [view, setView] = useState('open');   // the picture while designing: the envelope opened with its letter (as the recipient sees it) or sealed
  const [preview, setPreview] = useState(false);
  const [stampRun, setStampRun] = useState(0);
  const [stamping, setStamping] = useState(false);
  const [open, setOpen] = useState(false);
  const [unfolded, setUnfolded] = useState(false);
  const [burn, setBurn] = useState(false);
  const [status, setStatus] = useState('');
  const [wheel, setWheel] = useState(false);
  const sample = useSampleFiles(t);   // the preview's sample attachments (0 to 3)
  const wheelRef = useRef(null);
  const [account, setAccount] = useState({ state: 'loading', seal: null });   // the signed-in user's own seal, if any
  const set = (patch) => setDesign((d) => ({ ...d, ...patch }));

  const checkAccount = () => {
    setAccount((a) => ({ ...a, state: 'loading' }));
    fetchMySeal()
      .then((r) => setAccount(r.signedOut ? { state: 'out', seal: null } : { state: 'in', seal: r.seal }))
      .catch(() => setAccount({ state: 'error', seal: null }));
  };
  useEffect(checkAccount, []);
  // signing in happens in another tab: look again when this one comes back into view
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible' && account.state === 'out') checkAccount(); };
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, [account.state]);
  // a design that arrived with `seal-<id>` only knows the id: take the outline from the account, or fall back to the flame
  useEffect(() => {
    if (design.seal !== 'own' || design.sealPath || account.state === 'loading') return;
    if (account.state === 'in' && account.seal?.id === design.sealId && !account.seal.hidden) set({ sealPath: account.seal.pathD });
    else if (account.state === 'in') set({ seal: 'flame' });
  }, [account, design.seal, design.sealPath, design.sealId]);
  const ownSeal = () => (account.seal ? { seal: 'own', sealId: account.seal.id, sealPath: account.seal.pathD } : {});

  useEffect(() => { document.title = `${t('envelope.studioTitle')} - NoteBurner`; }, [t]);
  useEffect(() => {
    const dialog = wheelRef.current;
    if (wheel && dialog && !dialog.open) dialog.showModal();
    else if (!wheel && dialog?.open) dialog.close();
  }, [wheel]);

  const colour = paperColour(design);
  const sampleLetter = `${t('envelope.sampleGreeting')} ${t('envelope.sampleBody')} ${t('envelope.sampleEnd')}`;
  const font = FONTS[design.font];
  const letterStyle = { fontFamily: font.stack, fontStyle: font.style ?? 'normal', fontWeight: font.weight ?? 400, fontSize: font.size };

  const begin = (paper) => {
    if (paper) set({ paper });
    setStarted(true);
    setStatus(t('envelope.statusIntro'));
  };
  // Sealed always shows page 1 again (a letter with its pages turned would stay open on the left)
  const showView = (v) => { setView(v); if (v === 'sealed') sample.setPage(0); };
  const sealIt = () => { showView('sealed'); setStamping(true); setStampRun((n) => n + 1); setStatus(t('envelope.sealing')); };
  const startPreview = () => { sample.reset(); setPreview(true); setStatus(t('envelope.statusPreview')); };
  const stopPreview = () => { setPreview(false); setOpen(false); setBurn(false); setUnfolded(false); sample.reset(); setStatus(t('envelope.statusIntro')); };
  const useIt = () => {
    if (!sendDesign(toCode(design))) { setStatus(t('envelope.statusSaveFailed')); return; }
    setStatus(t('envelope.statusSaved'));
    globalThis.close();   // works when the create page opened this tab; otherwise the status above says what to do
  };

  const paperName = (id) => t(`envelope.paper.${id}`);

  if (!started) {
    return (
      <Shell t={t} scheme={scheme} setScheme={setScheme}>
        <section className="text-center pt-2" aria-labelledby="studio-hero">
          <div className="nbs-fan" aria-hidden="true">
            <div className="nbs-ring">
              {HERO_PAPERS.map((id, i) => <span key={id} className="nbs-mini" style={{ '--c': PAPERS[id], '--i': i }} />)}
            </div>
          </div>
          <h1 id="studio-hero" className="my-2 font-mono text-4xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-6xl">{t('envelope.studioTitle')}</h1>
          <p className="mx-auto mb-6 max-w-prose text-gray-600 dark:text-gray-300">{t('envelope.studioTagline')}</p>
          <button type="button" className="btn-primary rounded-full px-8 text-lg" onClick={() => begin()}>{t('envelope.studioStart')}</button>
          <ul className="mx-auto mt-8 flex max-w-2xl flex-wrap justify-center gap-2" aria-label={t('envelope.legendPaper')}>
            {HERO_PAPERS.map((id) => (
              <li key={id}>
                <button
                  type="button" aria-label={t('envelope.studioStartWith', { paper: paperName(id) })} onClick={() => begin(id)}
                  className="h-11 w-11 rounded-lg border-2 border-gray-300 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:border-gray-600" style={{ background: PAPERS[id] }}
                />
              </li>
            ))}
          </ul>
        </section>
      </Shell>
    );
  }

  return (
    <Shell t={t} scheme={scheme} setScheme={setScheme}>
      <h1 className="sr-only">{t('envelope.studioTitle')}</h1>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section aria-label={t('envelope.studioTitle')} className="min-w-0">
          <div className="rounded-2xl border border-gray-200 bg-white shadow dark:border-gray-700 dark:bg-gray-800">
            <EnvelopeScene
              design={design} letter={sampleLetter} stamp={<StampLayer design={design} />} withBurn
              sealLabel={t('envelope.breakSealLabel')} hint={t('envelope.breakSeal')}
              interactive={preview && !open} onSealClick={() => { setOpen(true); setStatus(t('envelope.opened')); }}
              open={preview ? open : view === 'open'} instant={!preview && view === 'open'} onUnfolded={() => setUnfolded(true)} burn={burn} onBurned={() => setStatus(t('envelope.burned'))}
              attachments={sample.count} files={sample.files} page={sample.page} labels={sample.labels}
              onDownload={(id) => { sample.tear(id); setStatus(t('envelope.fileTorn')); }}
              stampRun={stampRun} onStamped={() => { setStamping(false); setStatus(t('envelope.statusSealed')); }}
            />
          </div>
          {!preview && (
            <div role="radiogroup" aria-label={t('envelope.viewLabel')} className="mt-3 flex justify-center gap-2">
              {['open', 'sealed'].map((v) => (
                <Choice key={v} name="view" value={v} label={t(`envelope.view${v === 'open' ? 'Opened' : 'Sealed'}`)} checked={view === v} onChange={() => showView(v)} className="min-h-10 px-4 text-sm">
                  {t(`envelope.view${v === 'open' ? 'Opened' : 'Sealed'}`)}
                </Choice>
              ))}
            </div>
          )}
          <output className="mt-3 block min-h-6 text-center text-gray-700 dark:text-gray-300">{status}</output>
          {sample.files.length > 0 && (preview ? unfolded && !burn : view === 'open') && (
            <Suspense fallback={null}><PagePager t={t} page={sample.page} total={sample.files.length + 1} setPage={sample.setPage} /></Suspense>
          )}
          {preview && unfolded && !burn && (
            <div className="text-center">
              <button
                type="button" autoFocus onClick={() => { sample.setPage(0); setBurn(true); setStatus(t('envelope.burning')); }}
                className="inline-flex items-center gap-2 rounded-lg border border-orange-300 bg-orange-50 px-5 py-3 font-bold text-orange-800 hover:bg-orange-100 dark:border-orange-800 dark:bg-orange-950 dark:text-orange-300"
              >
                <Flame className="h-5 w-5" aria-hidden="true" />{t('envelope.burnNow')}
              </button>
            </div>
          )}
          {(preview || view === 'sealed') && (
          <div className="mx-auto mt-5 max-w-sm rotate-1 rounded bg-[#faf3e3] p-4 pb-7 text-[#3b3326] shadow-md" style={letterStyle} data-testid="sample-letter">
            <p className="m-0 mb-1.5">{t('envelope.sampleGreeting')}</p>
            <p className="m-0 mb-1.5">{t('envelope.sampleBody')}</p>
            <p className="m-0"><em>{t('envelope.sampleEnd')}</em></p>
            <span className="mt-2 block text-center font-sans text-[11px] font-semibold not-italic text-[#5f523f]">{t('envelope.letterCaption')}</span>
          </div>
          )}
        </section>

        <aside className="card self-start">
          {preview ? (
            <div>
              <h2 className="mb-1 font-bold text-gray-900 dark:text-white">{t('envelope.recipientTitle')}</h2>
              <p className="mb-2 text-sm text-gray-600 dark:text-gray-300">{t('envelope.recipientBody')}</p>
              <p className="mb-4 text-sm text-gray-600 dark:text-gray-300">{t('envelope.previewNote')}</p>
              <button type="button" className="btn-primary w-full" onClick={stopPreview}>{t('envelope.backToDesigning')}</button>
            </div>
          ) : (
            <>
              <div role="tablist" aria-label={t('envelope.stepsLabel')} className="mb-4 flex flex-wrap gap-1.5 border-b border-gray-200 pb-3 dark:border-gray-700">
                {STEPS.map((s) => (
                  <button
                    key={s} type="button" role="tab" id={`tab-${s}`} aria-selected={step === s} aria-controls={`panel-${s}`}
                    onClick={() => { setStep(s); showView(s === 'seal' ? 'sealed' : 'open'); }}
                    className="rounded-full border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 aria-selected:border-primary-700 aria-selected:bg-primary-700 aria-selected:text-white dark:border-gray-600 dark:text-gray-200"
                  >
                    {t(`envelope.step${s[0].toUpperCase()}${s.slice(1)}`)}
                  </button>
                ))}
              </div>

              <div role="tabpanel" id="panel-paper" aria-labelledby="tab-paper" hidden={step !== 'paper'}>
                <fieldset className="m-0 border-0 p-0">
                  <legend className="mb-2 font-semibold text-gray-900 dark:text-white">{t('envelope.legendPaper')}</legend>
                  <div className="flex flex-wrap gap-2">
                    {Object.keys(PAPERS).map((id) => (
                      <Choice key={id} name="paper" value={id} label={paperName(id)} checked={design.paper === id} onChange={() => set({ paper: id })} className="min-h-[52px] min-w-[52px] p-[3px]">
                        <span className="flex flex-1 items-center justify-center self-stretch rounded-lg px-1.5 text-[11px] leading-tight" style={{ background: PAPERS[id], color: textOn(PAPERS[id]) }}>{paperName(id)}</span>
                      </Choice>
                    ))}
                    <Choice
                      name="paper" value="custom" label={t('envelope.customName')} checked={design.paper === 'custom'}
                      onChange={() => { set({ paper: 'custom' }); setWheel(true); }} onClick={() => { if (design.paper === 'custom') setWheel(true); }}
                      className="min-h-[52px] min-w-[52px] p-[3px]"
                    >
                      <span
                        className="flex flex-1 items-center justify-center self-stretch rounded-lg px-1.5 text-[11px] leading-tight"
                        style={design.paper === 'custom' ? { background: design.custom, color: textOn(design.custom) } : { background: 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)', color: '#111', textShadow: '0 0 4px #fff' }}
                      >
                        {design.paper === 'custom' ? design.custom.toUpperCase() : t('envelope.customName')}
                      </span>
                    </Choice>
                  </div>
                </fieldset>
              </div>

              <div role="tabpanel" id="panel-pattern" aria-labelledby="tab-pattern" hidden={step !== 'pattern'}>
                <fieldset className="m-0 border-0 p-0">
                  <legend className="mb-2 font-semibold text-gray-900 dark:text-white">{t('envelope.legendPattern')}</legend>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(PATTERNS).map(([id, p]) => (
                      <Choice key={id} name="pattern" value={id} label={t(`envelope.pattern.${id}`)} checked={design.pattern === id} onChange={() => set({ pattern: id })} className="min-h-[52px] min-w-[52px] p-[3px]">
                        <span
                          className="flex flex-1 items-center justify-center self-stretch rounded-lg px-1.5 text-[11px] leading-tight"
                          style={{ backgroundColor: colour, backgroundImage: p.v, backgroundBlendMode: p.blend ?? 'normal', color: textOn(colour) }}
                        >
                          {t(`envelope.pattern.${id}`)}
                        </span>
                      </Choice>
                    ))}
                  </div>
                </fieldset>
              </div>

              <div role="tabpanel" id="panel-seal" aria-labelledby="tab-seal" hidden={step !== 'seal'}>
                <fieldset className="m-0 border-0 p-0">
                  <legend className="mb-2 font-semibold text-gray-900 dark:text-white">{t('envelope.legendSeal')} <span className="font-normal text-gray-600 dark:text-gray-300">{t('envelope.sealWax')}</span></legend>
                  <div className="flex flex-wrap gap-2">
                    {Object.keys(GLYPHS).map((id) => {
                      const choice = (
                        <Choice name="seal" value={id} label={t(`envelope.seal.${id}`)} checked={design.seal === id} onChange={() => set({ seal: id })} className="min-h-12 px-3.5 text-sm">
                          <GlyphIcon id={id} letter={design.letter} />{t(`envelope.seal.${id}`)}
                        </Choice>
                      );
                      if (id !== 'initial') return <Fragment key={id}>{choice}</Fragment>;
                      // the Initial button and its letter box are one unit: the box is always right beside the button, never wrapped away from it
                      return (
                        <div key={id} className="flex gap-1.5">
                          {choice}
                          {design.seal === 'initial' && (
                            <>
                              <label htmlFor="seal-letter" className="sr-only">{t('envelope.sealLetter')}</label>
                              <input
                                id="seal-letter" type="text" value={design.letter} maxLength={1} autoComplete="off" spellCheck={false}
                                aria-describedby="seal-letter-hint" className="input-field h-12 w-16 px-0 py-0 text-center text-xl font-bold uppercase"
                                onChange={(e) => { const c = e.target.value.toUpperCase(); if (c === '' || /^[A-Z]$/.test(c)) set({ letter: c || 'A' }); }}
                              />
                            </>
                          )}
                        </div>
                      );
                    })}
                    {account.seal && !account.seal.hidden && (
                      <Choice name="seal" value="own" label={t('envelope.seal.own')} checked={design.seal === 'own'} onChange={() => set(ownSeal())} className="min-h-12 px-3.5 text-sm">
                        <GlyphIcon id="own" path={account.seal.pathD} />{t('envelope.seal.own')}
                      </Choice>
                    )}
                  </div>
                </fieldset>
                {design.seal === 'initial' && <p id="seal-letter-hint" className="mt-2 text-xs text-gray-600 dark:text-gray-300">{t('envelope.sealLetterHint')}</p>}
                <OwnSeal
                  t={t} account={account} onRecheck={checkAccount} say={setStatus}
                  onSaved={(seal) => { setAccount({ state: 'in', seal }); set({ seal: 'own', sealId: seal.id, sealPath: seal.pathD }); }}
                  onDeleted={() => { setAccount({ state: 'in', seal: null }); if (design.seal === 'own') set({ seal: 'flame' }); }}
                />
              </div>

              <div role="tabpanel" id="panel-letter" aria-labelledby="tab-letter" hidden={step !== 'letter'}>
                <fieldset className="m-0 border-0 p-0">
                  <legend className="mb-2 font-semibold text-gray-900 dark:text-white">{t('envelope.legendFont')}</legend>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(FONTS).map(([id, f]) => (
                      <Choice key={id} name="font" value={id} label={t(`envelope.font.${id}`)} checked={design.font === id} onChange={() => set({ font: id })} className="min-h-12 px-3.5 text-sm">
                        <span style={{ fontFamily: f.stack, fontStyle: f.style ?? 'normal', fontWeight: f.weight ?? 400 }}>{t(`envelope.font.${id}`)} <span className="ml-2 opacity-70">Aa</span></span>
                      </Choice>
                    ))}
                  </div>
                </fieldset>
                <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">{t('envelope.fontNote')}</p>
              </div>

              <div role="tabpanel" id="panel-files" aria-labelledby="tab-files" hidden={step !== 'files'}>
                <fieldset className="m-0 border-0 p-0">
                  <legend className="mb-2 font-semibold text-gray-900 dark:text-white">{t('envelope.legendFiles')}</legend>
                  <div className="flex flex-wrap gap-2">
                    {[0, 1, 2, 3].map((n) => {
                      let label = t('envelope.filesNone');
                      if (n === 1) label = t('envelope.filesOne');
                      else if (n > 1) label = t('envelope.filesMany', { count: n });
                      return (
                        <Choice key={n} name="sample-files" value={String(n)} label={label} checked={sample.count === n} onChange={() => { sample.setCount(n); setView('open'); }} className="min-h-12 px-3.5 text-sm">
                          {label}
                        </Choice>
                      );
                    })}
                  </div>
                </fieldset>
                <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">{t('envelope.filesNote')}</p>
              </div>

              <div className="mt-5 flex flex-col gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
                <button type="button" className="btn-primary" onClick={useIt}>{t('envelope.useIt')}</button>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-secondary flex-1" disabled={stamping} onClick={sealIt}>{stampRun > 0 ? t('envelope.stampAgain') : t('envelope.sealIt')}</button>
                  <button type="button" className="btn-secondary flex-1" onClick={startPreview}>{t('envelope.previewAsRecipient')}</button>
                </div>
              </div>
            </>
          )}
        </aside>
      </div>

      <dialog
        ref={wheelRef} aria-labelledby="wheel-title" onClose={() => setWheel(false)}
        className="m-auto w-[min(340px,92vw)] rounded-2xl border border-gray-200 bg-white p-5 text-gray-900 shadow-2xl backdrop:bg-black/60 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
      >
        <h2 id="wheel-title" className="mb-3 font-bold">{t('envelope.customTitle')}</h2>
        {wheel && (
          <ColourWheel
            initial={design.custom || DEFAULT_CUSTOM_PAPER} t={t}
            onCancel={() => setWheel(false)} onApply={(hex) => { set({ paper: 'custom', custom: hex }); setWheel(false); }}
          />
        )}
      </dialog>
    </Shell>
  );
}

/** The page frame: a way back, the theme (the same three choices as NoteBurner's Settings) and the language. */
function Shell({ t, scheme, setScheme, children }) {
  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 dark:bg-gray-900 dark:text-gray-100">
      <header className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-5 pt-4">
        <a href="/" className="inline-flex items-center gap-1.5 font-mono font-bold hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-primary-600">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />{t('envelope.studioBack')}
        </a>
        <span className="flex-1" />
        <div role="group" aria-label={t('a11y.theme')} className="inline-flex rounded-full border border-gray-300 bg-white p-0.5 dark:border-gray-600 dark:bg-gray-800">
          {SCHEMES.map((s) => (
            <button
              key={s} type="button" aria-pressed={scheme === s} onClick={() => setScheme(s)}
              className="rounded-full px-3 py-1.5 text-sm font-semibold text-gray-700 aria-pressed:bg-primary-700 aria-pressed:text-white dark:text-gray-200"
            >
              {t(`a11y.theme_${s}`)}
            </button>
          ))}
        </div>
        <LanguageSwitcher />
      </header>
      <main id="main-content" className="mx-auto max-w-6xl px-5 pb-12 pt-4">{children}</main>
    </div>
  );
}
