import EnvelopeScene from './EnvelopeScene';
import useOwnSealPath from './useOwnSealPath';

/**
 * A small, still picture of the chosen envelope for the create form (docs/ENVELOPE_DESIGN.md): the same sealed scene the
 * sender sees after sending, shown scaled down. Decoration only (the scene hides itself from assistive technology; the
 * form's own text names the design). A lazy chunk: the create page loads it only once an envelope is chosen.
 */
export default function EnvelopePreview({ design }) {
  const shown = useOwnSealPath(design);
  return <EnvelopeScene design={shown} className="nbe-compact nbe-preview" />;
}
