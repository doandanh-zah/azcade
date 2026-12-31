import { defineConfig } from '@playwright/test'
export default defineConfig({
 testDir:'./tests/e2e',
 use:{launchOptions:process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{},baseURL:'http://127.0.0.1:4173',viewport:{width:1280,height:800}},
 webServer:{command:'npm run build && npm run preview -- --port 4173 --host 127.0.0.1',url:'http://127.0.0.1:4173',reuseExistingServer:!process.env.CI},
})
