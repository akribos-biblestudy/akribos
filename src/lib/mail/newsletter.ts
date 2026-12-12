import { colors, escapeHtml } from './brand.ts';

const reason = 'Du erhältst diesen Newsletter, weil du ihn in Akribos abonniert hast.';

/** Only plain-text web addresses become links. The original punctuation stays in the paragraph. */
function linkedText(text: string) {
	let html = '';
	let offset = 0;
	for (const match of text.matchAll(/\bhttps?:\/\/[^\s<>"'„“”«»]+/giu)) {
		const raw = match[0].replace(/[.,;:!?…]+$/u, '');
		const address = raw.endsWith(')') && !raw.includes('(') ? raw.slice(0, -1) : raw;
		if (!URL.canParse(address)) continue;
		const url = new URL(address);
		if (url.username || url.password) continue;
		html += escapeHtml(text.slice(offset, match.index));
		html += `<a href="${escapeHtml(url.href)}" target="_blank" rel="noopener noreferrer" style="color:${colors.green};text-decoration:underline;word-break:break-all;">${escapeHtml(address)}</a>`;
		offset = match.index + address.length;
	}
	return (html + escapeHtml(text.slice(offset))).replaceAll('\n', '<br>');
}

/** Delivery and the admin preview share the exact same message. Only delivery receives a token. */
export function newsletterMail(title: string, body: string, origin: string, token?: string) {
	const unsubscribe = new URL('/newsletter/unsubscribe', origin);
	unsubscribe.searchParams.set('token', token ?? 'VORSCHAU');
	const subject = title.trim();
	const content = body.trim().replace(/\r\n?/g, '\n');
	const paragraphs = content
		.split(/\n{2,}/)
		.map((text) => `<p style="margin:0 0 16px;">${linkedText(text)}</p>`)
		.join('\n');
	return {
		subject,
		text: `${content}\n\n${reason}\nNewsletter abbestellen: ${unsubscribe}`,
		html: `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${escapeHtml(subject)}</title>
  <style>
    @media only screen and (max-width: 460px) {
      .wrap { padding: 22px 12px !important; }
      .content { padding: 26px 22px 10px !important; }
      .footer { padding: 18px 22px !important; }
      h1 { font-size: 26px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:${colors.cream};color:${colors.ink};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed;background:${colors.cream};">
    <tr>
      <td class="wrap" align="center" style="padding:30px 20px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;table-layout:fixed;text-align:left;overflow-wrap:anywhere;word-break:break-word;">
          <tr>
            <td style="padding:0 4px 16px;color:${colors.green};font-size:21px;font-weight:700;letter-spacing:-.4px;">
              <span style="display:inline-block;width:28px;height:28px;margin-right:8px;border-radius:7px;background:${colors.green};color:${colors.lime};font-family:Georgia,serif;font-size:20px;line-height:28px;text-align:center;vertical-align:-1px;">A</span>Akribos
            </td>
          </tr>
          <tr>
            <td class="content" style="border-top:5px solid ${colors.lime};border-radius:12px 12px 0 0;background:${colors.white};padding:32px 38px 16px;font-size:16px;line-height:1.6;">
              <p style="margin:0 0 10px;font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:${colors.green};">Neuigkeiten</p>
              <h1 style="margin:0 0 20px;font-family:Georgia,'Times New Roman',serif;font-size:32px;font-weight:400;line-height:1.2;letter-spacing:-.4px;">${escapeHtml(subject)}</h1>
              ${paragraphs}
            </td>
          </tr>
          <tr>
            <td class="footer" style="padding:20px 38px;background:#fbfaf6;border-top:1px solid #e8e5dc;border-radius:0 0 12px 12px;font-size:13px;line-height:1.55;color:#58635a;">
              ${reason}<br>
              <a href="${escapeHtml(unsubscribe.href)}" target="_blank" rel="noopener noreferrer" style="color:${colors.green};text-decoration:underline;">Newsletter abbestellen</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
	};
}
