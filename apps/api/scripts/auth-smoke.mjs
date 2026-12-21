// Calls the running API like a real client and checks every step of the email/password flow.
// Usage: BASE_URL=http://localhost:3000 node scripts/auth-smoke.mjs
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const email = `smoke+${Date.now()}@example.com`;
const password = 'Str0ng!Passw0rd';
let failures = 0;

async function call(method, path, { body, token, cookie } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* no body */ }
  return { status: res.status, json };
}

function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  -> ${detail}`}`);
  if (!ok) failures += 1;
}

const registerBody = { email, name: 'Smoke Test', password, confirmPassword: password, acceptTerms: true };

let r = await call('POST', '/api/auth/register', { body: registerBody });
check('register a new user returns 201 with tokens', r.status === 201 && r.json?.data?.accessToken && r.json?.data?.refreshToken, `${r.status} ${JSON.stringify(r.json)?.slice(0, 200)}`);
const first = r.json?.data;

r = await call('POST', '/api/auth/register', { body: registerBody });
check('registering the same email again is rejected (4xx)', r.status >= 400 && r.status < 500, `${r.status}`);

r = await call('POST', '/api/auth/register', { body: { ...registerBody, email: `weak+${Date.now()}@example.com`, password: 'weak', confirmPassword: 'weak' } });
check('a weak password is rejected with 400', r.status === 400, `${r.status}`);

r = await call('GET', '/api/auth/me', { token: first?.accessToken });
check('GET /me with the access token returns the user', r.status === 200 && r.json?.data?.user?.email === email && r.json?.data?.user?.name === 'Smoke Test' && !JSON.stringify(r.json).includes('passwordHash'), `${r.status} ${JSON.stringify(r.json)?.slice(0, 200)}`);

r = await call('GET', '/api/auth/me');
check('GET /me without a token returns 401', r.status === 401, `${r.status}`);

r = await call('POST', '/api/auth/login', { body: { email, password: 'Wrong!Passw0rd1' } });
check('login with a wrong password returns 401', r.status === 401, `${r.status}`);

r = await call('POST', '/api/auth/login', { body: { email, password } });
check('login with the right password returns tokens', r.status === 200 && r.json?.data?.refreshToken, `${r.status} ${JSON.stringify(r.json)?.slice(0, 200)}`);
const session = r.json?.data;

r = await call('POST', '/api/auth/refresh', { body: { refreshToken: session?.refreshToken } });
check('refresh with a valid refresh token returns new tokens', r.status === 200 && r.json?.data?.accessToken, `${r.status} ${JSON.stringify(r.json)?.slice(0, 200)}`);
const rotated = r.json?.data;

r = await call('POST', '/api/auth/refresh', { body: { refreshToken: session?.refreshToken } });
check('re-using the old refresh token is rejected (rotation)', r.status === 401, `${r.status}`);

r = await call('GET', '/api/auth/sessions', { token: rotated?.accessToken });
check('GET /sessions lists sessions', r.status === 200, `${r.status} ${JSON.stringify(r.json)?.slice(0, 200)}`);

r = await call('POST', '/api/auth/logout', { token: rotated?.accessToken, cookie: `refresh_token=${rotated?.refreshToken}` });
check('logout succeeds', r.status === 200, `${r.status}`);

r = await call('POST', '/api/auth/refresh', { body: { refreshToken: rotated?.refreshToken } });
check('refresh after logout is rejected', r.status === 401, `${r.status}`);

r = await call('GET', '/api/auth/me', { token: rotated?.accessToken });
check('the access token stops working after logout', r.status === 401, `${r.status} (a logged-out token must not be accepted)`);

console.log(failures === 0 ? '\nAll auth checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
