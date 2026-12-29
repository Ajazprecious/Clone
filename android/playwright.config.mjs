import {defineConfig} from '@playwright/test';
export default defineConfig({testDir:'./test',testMatch:'browser.spec.mjs',workers:1,use:{baseURL:'http://127.0.0.1:8899',browserName:'chromium',headless:true,launchOptions:{args:['--no-sandbox']},screenshot:'off',trace:'off'},webServer:{command:'node test/e2e-server.mjs',url:'http://127.0.0.1:8899/health',reuseExistingServer:false,timeout:30000}});
