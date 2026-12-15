import EnvelopeScene from './EnvelopeScene';
import { DEFAULT_DESIGN } from './choices';
import StampLayer from './StampLayer';

/**
 * The small envelope on the home page (docs/ENVELOPE_DESIGN.md, stage 3). A lazy chunk: the home page loads it only when
 * the section is about to scroll into view. `run` counts the stampings to play; 0 shows the finished seal (reduced motion).
 */
export default function HomeEnvelope({ run }) {
  return <EnvelopeScene design={DEFAULT_DESIGN} stamp={<StampLayer design={DEFAULT_DESIGN} />} stampRun={run} className="nbe-compact" />;
}
