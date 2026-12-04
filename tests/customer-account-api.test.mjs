import test from 'node:test';
import assert from 'node:assert/strict';
import customerAccount from '../customer-account-api.mjs';

const request=(path,method='GET',headers={})=>new Request('https://grabzone.tech'+path,{method,headers});

test('ignores routes outside customer account API',async()=>{
  assert.equal(await customerAccount.fetch(request('/api/health'),{}),null);
});

test('rejects unsupported account methods',async()=>{
  const response=await customerAccount.fetch(request('/api/customer/account','DELETE'),{});
  assert.equal(response.status,405);
});

test('reports missing Clerk backend configuration without exposing secrets',async()=>{
  const response=await customerAccount.fetch(request('/api/customer/account'),{DB:{}});
  assert.equal(response.status,503);
  const body=await response.json();
  assert.equal(body.error,'Customer authentication is not configured. Set CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY to matching keys from the same Clerk instance.');
});

test('rejects malformed bearer tokens before database access',async()=>{
  const response=await customerAccount.fetch(request('/api/customer/account','GET',{Authorization:'Bearer invalid-token'}),{
    DB:{},CLERK_SECRET_KEY:'test-only-placeholder',CLERK_ISSUER:'https://example.clerk.accounts.dev'
  });
  assert.equal(response.status,401);
});

test('protects the GrabZone Members directory with an admin session',async()=>{
  const response=await customerAccount.fetch(request('/api/admin/grabzone-members'),{DB:{}},null);
  assert.equal(response.status,401);
});

test('rejects unsupported customer directory methods for admins',async()=>{
  const response=await customerAccount.fetch(request('/api/admin/grabzone-members','POST'),{DB:{}},{id:'admin-1'});
  assert.equal(response.status,405);
});

test('reports missing Clerk directory configuration to authenticated admins',async()=>{
  const response=await customerAccount.fetch(request('/api/admin/grabzone-members'),{DB:{}},{id:'admin-1'});
  assert.equal(response.status,503);
});
