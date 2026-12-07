export async function disableResendTracking({ apiKey, domainId, from }, fetcher = fetch) {
  if (!apiKey || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(domainId ?? '') || !from?.includes('@')) {
    throw new Error('Set RESEND_SETUP_API_KEY, RESEND_DOMAIN_ID and EMAIL_FROM before configuring tracking.');
  }
  const url = 'https://api.resend.com/domains/' + domainId;
  const request = (options) => fetcher(url, {
    headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
    redirect: 'error', signal: AbortSignal.timeout(10_000), ...options,
  });
  async function getDomain() {
    const response = await request();
    if (!response.ok) throw new Error('Resend could not read the sending domain (HTTP ' + response.status + ').');
    return response.json();
  }
  const domain = await getDomain();
  if (domain.name?.toLowerCase() !== from.split('@').at(-1).toLowerCase()) {
    throw new Error('RESEND_DOMAIN_ID must identify the domain used by EMAIL_FROM.');
  }
  const response = await request({
    method: 'PATCH',
    body: JSON.stringify({ open_tracking: false, click_tracking: false }),
  });
  if (!response.ok) throw new Error('Resend could not disable tracking (HTTP ' + response.status + ').');
  const verified = await getDomain();
  if (verified.open_tracking !== false || verified.click_tracking !== false) {
    throw new Error('Resend did not confirm that open and click tracking are both off.');
  }
}
