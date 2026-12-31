import { expect,test } from '@playwright/test'
const paths=['/','/listing/cinderstep-courier','/studio/sign-in','/studio/first-run','/studio/dashboard','/studio/games','/studio/create','/studio/tools','/studio/payouts','/studio/account','/editor/listing','/editor/media','/editor/build','/editor/review','/admin/sign-in','/admin/queue','/admin/inspect','/admin/request-changes']
for(const path of paths)test('renders '+path,async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(path)
 await expect(page.locator('#root')).not.toBeEmpty()
 await expect(page.getByText('Loading AZCADE…',{exact:true})).toHaveCount(0)
 await expect.poll(async()=>page.locator('img').evaluateAll(imgs=>imgs.filter(x=>!(x as HTMLImageElement).complete||!(x as HTMLImageElement).naturalWidth).length)).toBe(0)
 expect(errors).toEqual([])
})
test('creates and edits draft',async({page})=>{
 await page.goto('/studio/create')
 await page.getByRole('textbox',{name:'Game name'}).fill('Test Draft')
 await page.getByRole('button',{name:'Create draft'}).click()
 await expect(page).toHaveURL(/editor\/listing/)
 await expect(page.getByRole('heading',{name:'Test Draft'})).toBeVisible()
 await page.getByRole('textbox',{name:'Short description'}).fill('Local test game')
 await page.getByRole('button',{name:'Save and continue'}).click()
 await expect(page).toHaveURL(/editor\/media/)
})
