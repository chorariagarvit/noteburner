/**
 * Parse CHANGELOG.md into structured data
 * Format: Standard Keep a Changelog format
 */

const SECTION_KEYS = [
  ['added', 'features'],
  ['technical', 'technical'],
  ['security', 'security'],
  ['changed', 'changed'],
  ['fixed', 'fixed']
];

function newVersion(match) {
  return {
    version: `v${match[1]}`,
    date: match[2],
    title: '',
    features: [],
    technical: [],
    security: [],
    changed: [],
    fixed: [],
    status: 'released'
  };
}

/** Handle a "### Added - Title" line: remember the section and take the version title if unset. */
function readSectionHeader(sectionName, version) {
  // Parse section name and optional title
  const sectionParts = sectionName.split('-').map(s => s.trim());
  const sectionType = sectionParts[0].toLowerCase();
  const sectionTitle = sectionParts[1] || '';

  // Set title from first section if not already set
  if (!version.title && sectionTitle) {
    version.title = sectionTitle;
  }
  const found = SECTION_KEYS.find(([needle]) => sectionType.includes(needle));
  return found ? found[1] : null;
}

// "## [1.10.1] - 2026-02-24". The date starts with a non-space so the pattern has only one way to match.
const VERSION_HEADER = /^##\s+\[(\d+\.\d+\.\d+)\]\s+-\s+(\S.*)$/;
const SECTION_HEADER = /^###\s+(\S.*)$/;

/** The text of a "- text" bullet, or null when the line is not a bullet. */
function bulletText(line) {
  if (!line.startsWith('-') || !/^\s/.test(line.slice(1))) return null;
  return line.slice(1).trim() || null;
}

/** "**Title**" or "**Title**:" on its own is a subsection heading, not an item. */
function isSubsectionTitle(text) {
  if (!text.startsWith('**')) return false;
  let closed = null;
  if (text.endsWith('**:')) closed = text.slice(2, -3);
  else if (text.endsWith('**')) closed = text.slice(2, -2);
  return closed !== null && closed.length > 0 && !closed.includes('*');
}

/** What one (trimmed) line of the changelog is. */
function classifyLine(line) {
  const version = VERSION_HEADER.exec(line);
  if (version) return { kind: 'version', match: version };
  if (/^##\s/.test(line)) return { kind: 'other-heading' }; // Unversioned, a summary: ends the current version
  const section = SECTION_HEADER.exec(line);
  if (section) return { kind: 'section', name: section[1].trim() };
  const text = bulletText(line);
  if (text === null || isSubsectionTitle(text)) return { kind: 'skip' };
  return { kind: 'item', text };
}

export function parseChangelog(markdownText) {
  const versions = [];
  let currentVersion = null;
  let currentSection = null;

  for (const rawLine of markdownText.split('\n')) {
    const entry = classifyLine(rawLine.trim());

    if (entry.kind === 'version') {
      if (currentVersion) versions.push(currentVersion);
      currentVersion = newVersion(entry.match);
      currentSection = null;
    } else if (!currentVersion) {
      continue; // text before the first version
    } else if (entry.kind === 'other-heading') {
      versions.push(currentVersion);
      currentVersion = null;
      currentSection = null;
    } else if (entry.kind === 'section') {
      currentSection = readSectionHeader(entry.name, currentVersion);
    } else if (entry.kind === 'item' && currentSection && currentVersion[currentSection]) {
      currentVersion[currentSection].push(entry.text); // bullets, including nested ones
    }
  }

  // Add the last version
  if (currentVersion) versions.push(currentVersion);
  return versions;
}

/**
 * Get version status based on date and content
 */
export function getVersionStatus(version) {
  if (version.title.toLowerCase().includes('planned')) {
    return 'planned';
  }
  if (version.title.toLowerCase().includes('beta')) {
    return 'beta';
  }
  return 'released';
}

/**
 * Format date for display
 */
export function formatDate(dateString) {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) {
    return dateString; // Return as-is if invalid
  }
  
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
}
