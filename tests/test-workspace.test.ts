import {hasAdminPermissions,canViewAccountActivity} from '../lib/account-access';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {initializeApp,deleteApp} from 'firebase/app';
import {getFirestore} from 'firebase/firestore';
import {doc,collection,scopeTestDatabase} from '../lib/firestore';
import {testFixtures,testPrefix,testScope,testProfile,TEST_ACCOUNT_VIEWS,TEST_COLLECTIONS} from '../lib/test-workspace-model';
const app=initializeApp({projectId:'demo-workspace-boundary'},'workspace-boundary'),db=getFirestore(app);
after(()=>deleteApp(app));
test('business reference boundary scopes nested references and generated IDs without changing the live path',()=>{
 assert.equal(doc(db,'retailers','same-id').path,'retailers/same-id');
 const location={uid:'admin-uid',run:'generation-1'},prefix=testPrefix(location);scopeTestDatabase(db,location);
 assert.equal(doc(db,'retailers','same-id').path,prefix+'/retailers/same-id');
 assert.equal(doc(collection(db,'entries')).parent.path,prefix+'/entries');
 assert.equal(doc(db,'settings/routeManagement').path,prefix+'/settings/routeManagement');
 assert.throws(()=>doc(db,'testWorkspaces/admin-uid'),/not enabled/);
 assert.throws(()=>scopeTestDatabase(db,{...location,run:'generation-2'}),/Reload/);
 assert.notEqual(testScope('project:admin','one'),testScope('project:admin','two'));
 assert.throws(()=>testPrefix({uid:'../users',run:'one'}),/Invalid/);
});
test('reset fixtures contain only synthetic contacts and consistent opening inventory/cash',()=>{
 const fixtures=new Map(testFixtures('fixture-admin'));
 assert.equal(fixtures.get('inventoryProducts/test-product')!.quantityPieces,120);
 assert.equal(fixtures.get('inventoryViews/test-product')!.quantityPieces,120);
 assert.equal('costPaisa' in fixtures.get('inventoryViews/test-product')!,false);
 assert.equal(fixtures.get('cashAccounts/cash')!.balance,10000000);
 assert.deepEqual(fixtures.get('retailers/test-retailer')!.opening,[100000,0,0,0]);
 assert.equal(fixtures.get('vendors/test-vendor')!.balancePaisa,0);
 for(const [path,data] of fixtures){assert.ok(TEST_COLLECTIONS.includes(path.split('/')[0] as typeof TEST_COLLECTIONS[number]));if('phone'in data)assert.equal(data.phone,'');}
});
test('business modules cannot bypass the scoped reference boundary',async()=>{
 const allowed=new Set(['lib/firebase.ts','lib/firestore.ts','lib/backup-capture.ts','lib/auth-actions.ts','lib/test-workspace.ts','app/auth-gate.tsx','app/test-workspace.tsx']);
 for(const dir of ['app','lib'])for(const name of await readdir(dir)){
  if(!/\.tsx?$/.test(name))continue;const file=dir+'/'+name,source=await readFile(file,'utf8');
  if(!allowed.has(file))assert.doesNotMatch(source,/from ['"]firebase\/firestore['"]/,'Use the scoped Firestore boundary: '+file);
 }
});

test('accountant test profile has management permissions but no account activity access',()=>{
 const profile=testProfile('fixture-admin','accountant');assert.equal(profile.name,'Test Accountant');assert.equal(profile.role,'accountant');assert.equal(hasAdminPermissions(profile.role),true);assert.equal(canViewAccountActivity(profile.role),false);
 assert.equal(testProfile('fixture-admin','admin').name,'Test Admin');assert.equal(testProfile('fixture-admin','salesman').name,'Test Salesperson');
});

test('test role labels distinguish the four account equivalents without changing stored roles',()=>{
 assert.deepEqual(Object.values(TEST_ACCOUNT_VIEWS).map(view=>view.name),['Muhammad','Imran','Tajammul','Hassan']);
 assert.equal(testProfile('fixture','salesman').name,'Test Salesperson');
 assert.notEqual(TEST_ACCOUNT_VIEWS.salesman.name,TEST_ACCOUNT_VIEWS['zic-salesperson'].name);
});
