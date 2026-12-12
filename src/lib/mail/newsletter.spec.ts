import { describe, expect, it } from 'vitest';
import { newsletterMail } from './newsletter.ts';

const origin = 'https://reader.example';
const token = '27a3147e-459e-40df-a9df-f99c0c3f56a5';

describe('Newsletter und Vorschau', () => {
	it('zeigt dieselbe Mail wie beim Versand mit einem unbrauchbaren Platzhalter für die Abmeldung', () => {
		const body = 'Die neue Folge ist da!\r\n\r\nhttps://videos.example/folge?a=1&b=2';
		const preview = newsletterMail('  Lesepläne  ', body, origin);
		const actual = newsletterMail('Lesepläne', body, origin, token);
		expect(preview.subject).toBe('Lesepläne');
		expect(preview.text.replace('VORSCHAU', token)).toBe(actual.text);
		expect(preview.html.replace('VORSCHAU', token)).toBe(actual.html);
		expect(actual.text).toContain(body.replaceAll('\r', ''));
		expect(actual.html).toContain('href="https://videos.example/folge?a=1&amp;b=2"');
		for (const content of [actual.html, actual.text]) {
			expect(content).toContain(origin + '/newsletter/unsubscribe?token=' + token);
			expect(content).toContain('Newsletter abbestellen');
		}
	});

	it('rendert Titel und Redaktionstext als Klartext und verlinkt nur gültige Webadressen', () => {
		const title = '</title><script>1</script>';
		const body =
			'<b>Hallo</b>\nZeile zwei\n\njavascript:alert(1) data:text/html,hi https://name@videos.example/ https://? (https://videos.example/1).';
		const { html, text } = newsletterMail(title, body, origin, token);
		expect(text).toContain(body);
		expect(html).toContain('&lt;/title&gt;&lt;script&gt;1&lt;/script&gt;');
		expect(html).toContain('&lt;b&gt;Hallo&lt;/b&gt;<br>Zeile zwei');
		expect(html).not.toContain('<script>');
		expect(html).toContain('href="https://videos.example/1"');
		expect(html).toContain('</a>).');
		expect(html.match(/<a href=/g)).toHaveLength(2);
	});
});
