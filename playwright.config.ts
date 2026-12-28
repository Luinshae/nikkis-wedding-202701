import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir:'./tests/e2e',workers:1,fullyParallel:false,timeout:60000,expect:{timeout:10000},
  reporter:[['list'],['html',{open:'never'}]],
  use:{baseURL:'http://127.0.0.1:4311',channel:'chrome',headless:true,viewport:{width:390,height:844},locale:'zh-TW',timezoneId:'Asia/Taipei',trace:'retain-on-failure',screenshot:'only-on-failure'},
  webServer:{command:'node scripts/e2e-server.mjs',url:'http://127.0.0.1:4311/api/health',reuseExistingServer:false,timeout:30000},
});
