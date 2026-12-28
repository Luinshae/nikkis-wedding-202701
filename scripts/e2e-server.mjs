import { rmSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
const directory='test-results/e2e-data';rmSync(directory,{recursive:true,force:true});mkdirSync(directory,{recursive:true});
const server=spawn(process.execPath,['dist/src/server/index.js'],{stdio:'inherit',env:{...process.env,APP_MODE:'training',HOST:'127.0.0.1',PORT:'4311',APP_ORIGIN:'http://127.0.0.1:4311',DATA_DIR:directory}});
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>server.kill(signal));server.on('exit',code=>process.exit(code||0));
