// Rendering only: callers own transport, navigation and server-authorized mutations.
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const normalize = value => String(value ?? '').normalize('NFC').trim();
const sections = { overview: 'Overview', listing: 'Store listing', builds: 'Builds', review: 'Review' };
const button = (label, action, disabled = false, primary = false) => `<button type="button" class="gw-button${primary ? ' gw-primary' : ''}" data-workspace-action="${escape(action)}"${disabled ? ' disabled' : ''}>${escape(label)}</button>`;
const card = (title, body) => `<section class="gw-card"><h2>${escape(title)}</h2>${body}</section>`;
const pill = value => `<span class="gw-pill">${escape(value)}</span>`;
export function draftMetadata(values, previous) {
  return { name: normalize(values.name), description: normalize(values.description), maker: normalize(values.maker) || null,
    category: values.category || null, themeKey: values.themeKey || null,
    icon: previous.icon ?? null, keyArt: previous.keyArt ?? null, screenshots: [...(previous.screenshots ?? [])] };
}
export function renderCreateGame({ name = '', busy = false } = {}) {
  const valid = [...normalize(name)].length > 0 && [...normalize(name)].length <= 80;
  return `<section class="gw-create gw-card"><h1>Create game</h1><form data-workspace-form="create"><label>Game name<input name="name" value="${escape(name)}" required></label><p class="gw-helper">${[...normalize(name)].length} / 80 • Required</p><button class="gw-button gw-primary" type="submit"${!valid || busy ? ' disabled' : ''}>Create game</button></form></section>`;
}
function choices(name, title, values, selected, readonly) {
  // Preserve an unknown server selection without silently selecting a different option.
  const known = values.some(item => item.id === selected);
  const list = !known && selected ? [{id:selected,name:'Unavailable selection'}, ...values] : values;
  return `<label>${title}<select name="${name}"${readonly ? ' disabled' : ''}><option value="">Choose ${title.toLowerCase()}</option>${list.map(item => `<option value="${escape(item.id)}"${item.id === selected ? ' selected' : ''}>${escape(item.name)}</option>`).join('')}</select></label>`;
}
function image(value, alt) {
  try { const url = new URL(value?.url); if (value.kind === 'url' && url.protocol === 'https:') return `<img src="${escape(url.href)}" alt="${alt}" referrerpolicy="no-referrer">`; } catch { /* An invalid or absent image remains unavailable. */ }
  return '<div class="gw-art-placeholder">Artwork preview</div>';
}
export function renderGameWorkspace({ game, revision, publishedRevision = null, options = {categories:[],themeKeys:[],assets:[]}, section = 'overview', busy = false, locked = false, message = '' }) {
  if (!sections[section]) section = 'overview';
  const metadata = revision.metadata;
  const readonly = revision.submittedAt !== null || revision.review.state !== 'draft';
  const artifact = revision.artifact;
  const artwork = Boolean(metadata.icon && metadata.keyArt && metadata.screenshots?.length);
  const details = Boolean(normalize(metadata.name) && normalize(metadata.description) && metadata.category && metadata.themeKey);
  const state = revision.review.state;
  const readiness = `<dl class="gw-readiness">${[['Store details',details ? 'Complete' : 'Incomplete'],['Artwork',artwork ? 'Selected' : 'Incomplete'],['Android build',artifact?.validationStatus ?? 'No APK'],['Review',state]].map(([key,value]) => `<div><dt>${key}</dt><dd>${pill(value)}</dd></div>`).join('')}</dl>`;
  const live = card('Published version', publishedRevision ? `<p>Revision ${escape(publishedRevision.id)}</p><p>Published version unchanged.</p>` : '<p>No published version.</p>');
  const field = (key, title, value, helper = '') => `<label>${title}<input name="${key}" value="${escape(value)}"${readonly ? ' readonly' : ''}>${helper ? `<span class="gw-helper">${helper}</span>` : ''}</label>`;
  const art = card('Artwork', `<p>${artwork ? 'Artwork selected for this revision.' : options.assets.length ? 'Choose approved artwork for this revision.' : 'No approved assets yet. Icon, key art and a screenshot are required for review; drafts can be saved without them.'}</p>${button('Choose artwork','artwork',readonly || busy || !options.assets.length)}`);
  let body;
  if (section === 'listing') body = `<form data-workspace-form="metadata"><div class="gw-columns"><section class="gw-card gw-fields"><h2>Game details</h2><div class="gw-field-row">${field('name','Game name',metadata.name,`${[...normalize(metadata.name)].length} / 80 • Required`)}${field('maker','Maker (optional)',metadata.maker)}</div><label>Description<textarea name="description"${readonly ? ' readonly' : ''}>${escape(metadata.description)}</textarea><span class="gw-helper">${[...normalize(metadata.description)].length} / 4000 • Required for review</span></label><div class="gw-field-row">${choices('category','Category',options.categories,metadata.category,readonly)}${choices('themeKey','Theme',options.themeKeys.map(id=>({id,name:({cometCourier:'Comet Courier',blockBloom:'Block Bloom',orbitHop:'Orbit Hop',emberRun:'Ember Run',tideTiles:'Tide Tiles',runeRunner:'Rune Runner'})[id] ?? id})),metadata.themeKey,readonly)}</div></section><aside class="gw-rail">${card('Store preview',`${image(metadata.keyArt,'Selected game key art')}<p>${escape(metadata.name)}</p><p>Android game</p><p>${artwork ? 'Artwork selected' : 'Artwork not selected'}</p>`)}${art}</aside></div>${readonly ? '' : `<div class="gw-actions"><button class="gw-button gw-primary" type="submit"${busy ? ' disabled' : ''}>Save draft</button></div>`}</form>`;
  else if (section === 'builds') {
    const rows = [[readonly ? 'Selected revision' : 'Current draft',revision],...(publishedRevision && publishedRevision.id !== revision.id ? [['Published revision',publishedRevision]] : [])];
    body = `<div class="gw-actions">${button('Upload APK','upload',true,true)}</div>${card('Builds',`<p>Each submitted revision keeps its own immutable APK.</p><div class="gw-table-wrap"><table><thead><tr><th>Revision</th><th>Build</th><th>Validation</th><th>Action</th></tr></thead><tbody>${rows.map(([label,item])=>`<tr><td>${escape(label)}</td><td>${escape(item.artifact?.versionName ?? 'No verified build')}</td><td>${pill(item.artifact?.validationStatus ?? 'Not checked')}</td><td>${button('View',`revision:${item.id}`)}</td></tr>`).join('')}</tbody></table></div>${artifact ? `<dl class="gw-identity">${[['Package',artifact.packageName],['Version',artifact.versionName],['Bytes',artifact.byteLength],['SHA-256',artifact.sha256],['Signing certificate',artifact.signingCertificateSha256]].map(([label,value])=>`<div><dt>${label}</dt><dd>${escape(value ?? '[TBD]')}</dd></div>`).join('')}</dl>` : ''}<p>Uploads are not available yet.</p>${artifact?.validationStatus === 'failed' ? `<p role="status">${escape('APK validation failed.')}</p>` : ''}`)}`;
  } else {
    const title = section === 'review' ? 'Review readiness' : 'Prepare for review';
    const feedback = revision.review.feedback ?? [];
    body = `<div class="gw-columns">${card(title,`${readiness}<p class="gw-helper">${readonly ? 'This submitted revision is read only.' : 'Complete your listing and add a validated APK before submitting this revision.'}</p>${section === 'review' ? button('Submit for review','submit',true) : button('Edit store listing','listing',readonly)}`)}<aside class="gw-rail">${section === 'review' ? card('Review feedback',feedback.length ? feedback.map(item=>`<p>${escape(item.message)}</p>`).join('') : '<p>No feedback yet.</p>') : card('Current revision',`<p>Revision ${escape(revision.id)} • ${escape(state)}</p>${button('View builds','builds')}`)}${live}</aside></div>`;
  }
  if (section === 'listing' && locked) body = `<fieldset class="gw-lock" disabled>${body}</fieldset>`;
  return `<div class="game-workspace"><aside class="gw-sidebar"><div class="gw-card"><p>${escape(metadata.name || game.slug)}</p><p class="gw-helper">Game workspace</p></div><nav aria-label="Game workspace">${Object.entries(sections).map(([key,title])=>`<button class="gw-nav" data-workspace-action="${key}"${key === section ? ' aria-current="page"' : ''}>${title}</button>`).join('')}</nav></aside><main id="main" tabindex="-1" class="gw-main"><h1>${sections[section]}</h1><p class="gw-helper">${readonly ? 'Submitted revision' : 'Draft revision'}</p><div class="gw-status"><span>${escape(state)}</span><span>${publishedRevision ? 'Published version unchanged' : 'Not published'}</span></div>${message ? `<p role="status">${escape(message)}</p>` : ''}${body}</main></div>`;
}
