import { draftMetadata, renderCreateGame, renderGameWorkspace } from './game-workspace.mjs';
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function createDraftWorkspace({ api, changed, key = () => crypto.randomUUID(), now = Date.now }) {
  let epoch = 0, pending = null, cooldown = 0;
  let state = { games: [], busy: false, message: '', section: 'overview' };
  const emit = () => changed();
  function clear() { epoch++; pending = null; cooldown = 0; state = { games: [], busy: false, message: '', section: 'overview' }; }
  async function run(work) {
    if (state.busy || now() < cooldown) return;
    const captured = epoch;
    state.busy = true; state.message = ''; emit();
    try { await work(() => { if (captured !== epoch) throw new Error('Session changed'); }); }
    catch (error) {
      if (captured !== epoch) return;
      if (error.status === 401 || error.kind === 'signed-out' || error.kind === 'session-changed') { clear(); state.message = 'Your session ended. Sign in again.'; }
      else {
        if (error.status === 429) {
          const value = error.retryAfter;
          const delay = /^\d+$/.test(value ?? '') ? Number(value) * 1000 : Date.parse(value) - now();
          cooldown = Number.isFinite(delay) && delay >= 0 ? now() + delay : Infinity;
        }
        state.message = error.status === 409 ? 'This revision changed. Your input is preserved. Reload to discard it and load the latest revision.' :
          pending ? 'The result could not be confirmed. Your input is preserved. Retry the same attempt before making another change.' : 'Could not load your games. Try again.';
      }
    } finally { if (captured === epoch) { state.busy = false; emit(); } }
  }
  async function load(gameId, revisionId, guard) {
    const [{data: detail}, {data: options}] = await Promise.all([api.game(gameId), api.metadataOptions()]); guard();
    const id = revisionId || detail.game.draftRevisionId || detail.game.publishedRevisionId;
    if (!id) throw new Error('No revision');
    const [result, history, published] = await Promise.all([api.revision(gameId,id), api.review(gameId,id), detail.game.publishedRevisionId && detail.game.publishedRevisionId !== id ? api.revision(gameId,detail.game.publishedRevisionId) : null]); guard();
    if (!/^"[^"\r\n]+"$/.test(result.etag ?? '')) throw new Error('Missing revision validator');
    state = {...state, game:detail.game, revision:{...result.data,review:history.data.review}, history:history.data.decisions, etag:result.etag, options, published:published?.data ?? (detail.game.publishedRevisionId === id ? result.data : null), creating:false};
  }
  async function mutate(operation, guard) {
    pending ??= {...operation,key:key()};
    const op = pending;
    let result;
    try {
      result = op.type === 'create' ? await api.createGame(op.body,op.key) : op.type === 'successor' ? await api.createRevision(op.game,op.body,op.key) : await api.mutate('patch',{game:op.game,revision:op.revision,body:op.body,etag:op.etag,idempotencyKey:op.key});
    } catch(error) { if (error.status && error.status !== 429 && error.status < 500) pending = null; throw error; }
    guard(); pending = null; state.creating = false;
    // A successful mutation is final even if the subsequent read fails.
    const gameId = op.type === 'create' ? result.data.game.id : op.game;
    const revisionId = op.type === 'create' ? result.data.revision.id : result.data.id;
    state.message = 'Saved. Refreshing the authoritative revision.';
    await load(gameId,revisionId,guard);
  }
  return {
    clear,
    capture(values) { if (state.revision?.submittedAt === null && state.revision.review.state === 'draft' && !state.busy) state.revision = {...state.revision,metadata:draftMetadata(values,state.revision.metadata)}; },
    list: () => run(async guard => { const {data} = await api.games(); guard(); state.games = data; state.game = null; state.creating = false; }),
    open: (id, revision) => run(guard => load(id,revision,guard)),
    create: name => run(guard => mutate({type:'create',body:{name}},guard)),
    save: values => run(guard => { if (state.revision?.submittedAt !== null || state.revision.review.state !== 'draft') throw Error('Readonly revision'); state.revision = {...state.revision, metadata:draftMetadata(values,state.revision.metadata)}; return mutate({type:'patch',game:state.game.id,revision:state.revision.id,etag:state.etag,body:{metadata:state.revision.metadata}},guard); }),
    action(action) {
      if (['overview','listing','builds','review'].includes(action)) { state.section = action; emit(); }
      if (action === 'new' && !pending && !state.busy) { state.creating = true; state.game = null; emit(); }
      if (action === 'reload' && !pending) return this.open(state.game.id,state.revision.id);
      if (action === 'retry') return pending ? run(guard => mutate(pending,guard)) : state.game ? this.open(state.game.id,state.revision.id) : this.list();
    },
    render() {
      const notice = state.message ? `<p role="status">${escape(state.message)}</p><button class="gw-button" data-workspace-action="retry"${state.busy ? ' disabled' : ''}>Retry</button>${state.game && !pending ? '<button class="gw-button" data-workspace-action="reload">Reload revision</button>' : ''}` : '';
      if (state.creating) return notice + renderCreateGame({busy:state.busy});
      if (state.game) return notice + renderGameWorkspace({game:state.game,revision:state.revision,publishedRevision:state.published,options:state.options,section:state.section,busy:state.busy});
      return `<main id="main" class="content"><h1>My games</h1>${notice}<button class="gw-button gw-primary" data-workspace-action="new"${state.busy ? ' disabled' : ''}>Create game</button>${state.busy ? '<p role="status">Loading games...</p>' : state.games.length ? `<ul>${state.games.map(game=>`<li><button class="gw-button" data-owned-game="${escape(game.id)}">${escape(game.slug)}</button></li>`).join('')}</ul>` : '<p>No games yet.</p>'}</main>`;
    },
    snapshot: () => structuredClone(state),
  };
}
