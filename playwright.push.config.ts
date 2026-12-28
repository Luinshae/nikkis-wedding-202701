import {defineConfig} from '@playwright/test';
export default defineConfig({testDir:'./tests/push-e2e',outputDir:'test-results/push-browser',workers:1,fullyParallel:false,timeout:60000,expect:{timeout:10000},reporter:[['list']],
  use:{baseURL:'http://127.0.0.1:4316',channel:'chrome',headless:true,viewport:{width:390,height:844},locale:'zh-TW',timezoneId:'Asia/Taipei',screenshot:'only-on-failure',trace:'retain-on-failure'},
  webServer:{command:'node --import tsx scripts/push-e2e-server.mjs',url:'http://127.0.0.1:4316/api/health',reuseExistingServer:false,timeout:30000}});
