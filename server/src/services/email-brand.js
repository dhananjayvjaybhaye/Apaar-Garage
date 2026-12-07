export const storeName = 'Apaar Garage';
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => entities[character]);

export function brandedEmail(title, content, { logoUrl, supportEmail }) {
  const logo = logoUrl ? `<img src="${escapeHtml(logoUrl)}" width="140" height="75" alt="${storeName}" style="display:block;border:0">` : '';
  return `${logo}<p><strong>${storeName}</strong></p><h1>${escapeHtml(title)}</h1>${content}
    <p>${storeName} · ${escapeHtml(supportEmail)}</p>`;
}
