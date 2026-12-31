// Isolated emulator probe; never points at production.
import {spawn} from 'node:child_process';
import {installCaptureRules} from './capture-emulator.mjs';
const baseline=process.env.CAPTURE_PROBE_BASELINE==='true';
await installCaptureRules(!baseline);
const args=['--import','tsx','--test'];
if(process.argv[2]&&process.argv[2]!=='all')args.push('--test-name-pattern='+process.argv[2]);
const file=process.argv[3]||'tests/settlement-emulator.test.ts';
if(!/^tests\/[a-z0-9-]+-emulator\.test\.(ts|mjs)$/.test(file))throw Error('Use an emulator test file');
args.push(file);
const child=spawn(process.execPath,args,{stdio:'inherit',env:{...process.env,NEXT_PUBLIC_INCREMENTAL_CAPTURE:baseline?'false':'true'}});
const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});
process.exitCode=typeof code==='number'?code:1;
