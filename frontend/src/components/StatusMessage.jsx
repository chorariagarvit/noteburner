/**
 * A result message under a form. Errors are announced at once (role="alert"); anything else is a polite
 * status, which is what the native <output> element already means.
 */
export default function StatusMessage({ type, className = '', children }) {
  if (type === 'error') {
    return <div role="alert" className={className}>{children}</div>;
  }
  return <output className={`block ${className}`}>{children}</output>;
}
