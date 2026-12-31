import { beforeEach,describe,expect,it } from 'vitest'
import { seedGames,useStore } from '../src/state/store'
import { gameApi } from '../src/services/api'
describe('mock game workflow',()=>{
 beforeEach(()=>useStore.setState({games:structuredClone(seedGames),selectedId:'chill-night',session:null,feedback:[],wallet:''}))
 it('creates a draft and selects it',async()=>{
  const game=await gameApi.create('New Game','Arcade')
  expect(game.status).toBe('Draft')
  expect(useStore.getState().selectedId).toBe(game.id)
  expect((await gameApi.list()).some(g=>g.name==='New Game')).toBe(true)
 })
 it('edits game metadata and submits to review',async()=>{
  await gameApi.update('pixel-courier',{description:'Updated',status:'In review'})
  expect((await gameApi.list()).find(g=>g.id==='pixel-courier')).toMatchObject({description:'Updated',status:'In review'})
 })
 it('stores review feedback and updates status',()=>{
  useStore.getState().sendFeedback({gameId:'rook-rush',reasons:['Screenshots'],areas:['Media'],note:'Replace marketing artwork.'})
  expect(useStore.getState().feedback).toHaveLength(1)
  expect(useStore.getState().games.find(g=>g.id==='rook-rush')?.status).toBe('Changes requested')
 })
 it('supports demo sign in and sign out',()=>{
  useStore.getState().signIn({email:'demo@example.com',role:'builder'})
  expect(useStore.getState().session?.role).toBe('builder')
  useStore.getState().signOut()
  expect(useStore.getState().session).toBeNull()
 })
})
