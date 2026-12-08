/* ============================================================
   邮件订阅接口  —  functions/api/subscribe.js
   ------------------------------------------------------------
   POST /api/subscribe   { "email": "a@b.com" }
   把邮箱写进 Resend 的 Audience（名单、退订、合规都由 Resend 托管）。

   Pages 环境变量（Cloudflare → Pages → 项目 → Settings → Variables）：
     RESEND_API_KEY      re_xxxxxxxx
     RESEND_AUDIENCE_ID  xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
   未配置时返回 503，前端显示「订阅失败，请稍后再试」。
   ============================================================ */

const json = (body, status) =>
  new Response(JSON.stringify(body), {
    status: status || 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store'
    }
  });

export async function onRequestPost({ request, env }) {
  const ct = request.headers.get('content-type') || '';
  if (ct.indexOf('application/json') === -1) return json({ ok: false, error: 'bad_request' }, 415);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'bad_request' }, 400);
  }

  const email = String(body && body.email ? body.email : '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 160) {
    return json({ ok: false, error: 'invalid_email' }, 400);
  }

  const key = env.RESEND_API_KEY;
  const audience = env.RESEND_AUDIENCE_ID;
  if (!key || !audience) return json({ ok: false, error: 'not_configured' }, 503);

  let res;
  try {
    res = await fetch(`https://api.resend.com/audiences/${audience}/contacts`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${key}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({ email, unsubscribed: false })
    });
  } catch (err) {
    return json({ ok: false, error: 'network' }, 502);
  }

  const text = await res.text();

  // 已存在 → 视为订阅成功（幂等），避免用户重复提交看到报错
  if (res.ok || res.status === 409 || /already exists/i.test(text)) {
    return json({ ok: true, existing: !res.ok });
  }

  return json({ ok: false, error: 'provider', detail: text.slice(0, 300) }, 502);
}

export async function onRequestGet() {
  return json({ ok: true, service: 'subscribe', hint: 'POST {"email":"..."}' });
}
