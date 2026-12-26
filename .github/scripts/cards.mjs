// Draws the "Expedition report" and "Weapons of choice" cards from the GitHub API,
// so the profile does not depend on a third-party stats service staying online.
// Usage: GITHUB_TOKEN=... node cards.mjs <github-login> <output-dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [login, outDir = 'dist'] = process.argv.slice(2);
const token = process.env.GITHUB_TOKEN;
if (!login || !token) {
  console.error('Usage: GITHUB_TOKEN=... node cards.mjs <github-login> [output-dir]');
  process.exit(1);
}

const theme = { bg: '#14101f', border: '#2a2140', title: '#ff9f43', text: '#e8dccb', muted: '#8a8a92', accent: '#ff7a1a' };
const font = "'Segoe UI', Ubuntu, 'Helvetica Neue', Arial, sans-serif";

const query = `query ($login: String!) {
  user(login: $login) {
    pullRequests { totalCount }
    issues { totalCount }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      contributionCalendar { totalContributions }
    }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      nodes {
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name color } } }
      }
    }
  }
}`;

async function fetchUser() {
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
    body: JSON.stringify({ query, variables: { login } }),
  });
  const body = await response.json();
  if (!response.ok || body.errors || !body.data?.user) {
    throw new Error(`GitHub API failed (${response.status}): ${JSON.stringify(body.errors ?? body)}`);
  }
  return body.data.user;
}

const escape = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const number = (value) => new Intl.NumberFormat('en-US').format(value);

function frame(width, height, title, body, extraStyle = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escape(title)}">
  <style>
    text { font-family: ${font}; }
    .fade { opacity: 0; animation: fade .6s ease-out forwards; }
    @keyframes fade { from { opacity: 0; transform: translateX(-6px); } to { opacity: 1; transform: none; } }
    ${extraStyle}
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; } .fade { opacity: 1; } }
  </style>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="12" fill="${theme.bg}" stroke="${theme.border}" stroke-width="2"/>
  <text x="24" y="38" font-size="20" font-weight="800" fill="${theme.title}">${escape(title)}</text>
${body}
</svg>
`;
}

function statsCard(user) {
  const repos = user.repositories;
  const stars = repos.nodes.reduce((sum, repo) => sum + repo.stargazerCount, 0);
  const contributions = user.contributionsCollection;
  const rows = [
    ['Contributions this year', contributions.contributionCalendar.totalContributions],
    ['Commits this year', contributions.totalCommitContributions + contributions.restrictedContributionsCount],
    ['Pull requests', user.pullRequests.totalCount],
    ['Issues', user.issues.totalCount],
    ['Stars earned', stars],
    ['Public repos', repos.totalCount],
  ];
  const body = rows.map(([label, value], i) => {
    const y = 72 + i * 22;
    return `  <g class="fade" style="animation-delay:${(0.15 * i).toFixed(2)}s">
    <path transform="translate(26 ${y - 11}) scale(.55)" d="M10 0 L13 7 L20 10 L13 13 L10 20 L7 13 L0 10 L7 7 Z" fill="${theme.accent}"/>
    <text x="46" y="${y}" font-size="13.5" font-weight="600" fill="${theme.text}">${label}:</text>
    <text x="250" y="${y}" font-size="13.5" font-weight="800" fill="#ffffff">${number(value)}</text>
  </g>`;
  }).join('\n');
  // A spinning shuriken inside a pulsing chakra ring, for the anime look of the rest of the profile.
  const emblem = `  <g transform="translate(372 120)">
    <circle r="46" fill="none" stroke="${theme.accent}" stroke-width="3" opacity=".35" class="pulse"/>
    <circle r="38" fill="#1d1430" stroke="${theme.accent}" stroke-width="2"/>
    <g class="spin"><path d="M0 -30 L7 -7 L30 0 L7 7 L0 30 L-7 7 L-30 0 L-7 -7 Z" fill="#c9d1e0" stroke="#1b1426" stroke-width="2"/><circle r="5" fill="${theme.bg}"/></g>
  </g>`;
  const style = `.spin { animation: spin 2.4s linear infinite; }
    .pulse { transform-box: fill-box; transform-origin: center; animation: pulse 2s ease-in-out infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes pulse { 50% { transform: scale(1.08); opacity: .8; } }`;
  return frame(460, 210, 'Expedition report', `${body}\n${emblem}`, style);
}

function languagesCard(user) {
  const totals = new Map();
  for (const repo of user.repositories.nodes) {
    for (const { size, node } of repo.languages.edges) {
      const entry = totals.get(node.name) ?? { size: 0, color: node.color ?? theme.muted };
      entry.size += size;
      totals.set(node.name, entry);
    }
  }
  const sum = [...totals.values()].reduce((total, entry) => total + entry.size, 0);
  const top = [...totals.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 6);
  if (sum === 0 || top.length === 0) {
    return frame(460, 210, 'Weapons of choice', `  <text x="24" y="90" font-size="14" fill="${theme.muted}">No public code yet. The scrolls are sealed.</text>`);
  }

  const barWidth = 412;
  let offset = 0;
  const segments = top.map(([, entry]) => {
    const width = (entry.size / sum) * barWidth;
    const rect = `<rect x="${(24 + offset).toFixed(1)}" y="58" width="${width.toFixed(1)}" height="10" fill="${entry.color}"/>`;
    offset += width;
    return rect;
  }).join('');
  const legend = top.map(([name, entry], i) => {
    const x = i % 2 === 0 ? 24 : 240;
    const y = 104 + Math.floor(i / 2) * 32;
    const percent = ((entry.size / sum) * 100).toFixed(2);
    return `  <g class="fade" style="animation-delay:${(0.3 + 0.12 * i).toFixed(2)}s">
    <circle cx="${x + 6}" cy="${y - 5}" r="6" fill="${entry.color}"/>
    <text x="${x + 20}" y="${y}" font-size="13.5" fill="${theme.text}">${escape(name)} ${percent}%</text>
  </g>`;
  }).join('\n');
  const style = `.grow { transform-box: fill-box; transform-origin: left center; animation: grow 1.2s cubic-bezier(.2,.8,.2,1) forwards; transform: scaleX(0); }
    @keyframes grow { to { transform: scaleX(1); } }
    @media (prefers-reduced-motion: reduce) { .grow { transform: none; } }`;
  const bar = `  <clipPath id="bar"><rect x="24" y="58" width="${barWidth}" height="10" rx="5"/></clipPath>
  <g clip-path="url(#bar)"><g class="grow">${segments}</g></g>`;
  return frame(460, 210, 'Weapons of choice', `${bar}\n${legend}`, style);
}

const user = await fetchUser();
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'stats.svg'), statsCard(user));
writeFileSync(join(outDir, 'languages.svg'), languagesCard(user));
console.log(`Wrote stats.svg and languages.svg to ${outDir}`);
