import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const OWNER = 'loklifay';
const REPOSITORIES = { kitsu: 'kitsu', rinva: 'rinva', sieva: 'sieva', verqis: 'verqis-client' };
const README = 'README.md';
const BLOCK = /(<!-- projects:start -->\n)([\s\S]*?)(<!-- projects:end -->)/;
const PLATE = /(?:rows|tiles)\/([a-z0-9-]+)\.svg/;
const WIDE = '(min-width: 1280px)';
// From 1280 px the README column is 846 px wide: two tiles and the space between them fit.
const TILE_WIDTH = 419;

async function latestRelease(repository) {
	const headers = { Accept: 'application/vnd.github+json', 'User-Agent': `${OWNER}-profile` };

	if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

	const response = await fetch(
		`https://api.github.com/repos/${OWNER}/${repository}/releases?per_page=10`,
		{
			headers,
			signal: AbortSignal.timeout(15_000)
		}
	);

	if (response.status === 404) return null;
	if (!response.ok) throw new Error(`${repository}: GitHub answered ${response.status}`);

	const releases = await response.json();
	const latest = releases.find((release) => !release.draft && release.published_at);

	return latest ? { tag: latest.tag_name, date: latest.published_at } : null;
}

function updatePlates(id, release) {
	for (const file of [`rows/${id}.svg`, `tiles/${id}.svg`]) {
		if (!existsSync(file)) continue;

		const before = readFileSync(file, 'utf8');
		const after = before
			.replace(/(<text id="version"[^>]*>)[^<]*(<\/text>)/, `$1${release.tag}$2`)
			.replace(/(<rect id="pill"[^>]*?) stroke-dasharray="[^"]*"/, '$1');

		if (after === before) continue;

		writeFileSync(file, after);
		console.log(`${file}: ${release.tag}`);
	}
}

function parse(line) {
	const id = PLATE.exec(line)?.[1];
	const alt = /alt="([^"]*)"/.exec(line)?.[1];

	if (!id || alt === undefined) throw new Error(`Not a project line: ${line}`);

	return { id, alt, href: /<a href="([^"]*)"/.exec(line)?.[1] };
}

function render({ id, alt, href }, full) {
	for (const file of [`rows/${id}.svg`, `tiles/${id}.svg`]) {
		if (!existsSync(file)) throw new Error(`${file} is missing`);
	}

	const source = full
		? `<source media="${WIDE}" srcset="rows/${id}.svg">`
		: `<source media="${WIDE}" srcset="tiles/${id}.svg" width="${TILE_WIDTH}">`;
	const picture = `<picture>${source}<img src="tiles/${id}.svg" alt="${alt}" width="100%"></picture>`;

	return href ? `<a href="${href}">${picture}</a>` : picture;
}

const releases = {};

for (const [id, repository] of Object.entries(REPOSITORIES)) {
	releases[id] = await latestRelease(repository);

	if (releases[id]) updatePlates(id, releases[id]);
}

const readme = readFileSync(README, 'utf8');
const match = BLOCK.exec(readme);

if (!match) throw new Error(`${README} has no projects:start ... projects:end block`);

const projects = match[2]
	.split('\n')
	.filter(Boolean)
	.map((line) => {
		const project = parse(line);
		const release = releases[project.id];

		if (release && !project.href && REPOSITORIES[project.id]) {
			project.href = `https://github.com/${OWNER}/${REPOSITORIES[project.id]}`;
		}

		return { ...project, date: release?.date ?? '' };
	});

projects.sort((a, b) => b.date.localeCompare(a.date));

const odd = projects.length % 2 === 1;
const lines = projects.map((project, index) =>
	render(project, odd && index === projects.length - 1)
);
const updated = readme.replace(BLOCK, `$1${lines.join('\n')}\n$3`);

if (updated !== readme) {
	writeFileSync(README, updated);
	console.log(`${README}: projects laid out`);
}
