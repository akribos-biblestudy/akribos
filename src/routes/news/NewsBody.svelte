<script lang="ts">
	import { marked, type Token } from 'marked';

	let { body, markdown }: { body: string; markdown: boolean } = $props();

	// GitHub content is untrusted. Use the lexer only and render a subset with Svelte.
	// Keep editorial notices as plain text, except for explicit web addresses.
	const parsed = $derived.by(() => {
		if (!markdown || body.length > 32_768) return null;
		try {
			return marked.lexer(body);
		} catch {
			return null;
		}
	});

	const addresses = /(https:\/\/[^\s<>"'„“”«»]*[^\s<>"'„“”«».,;:!?…)])/giu;
	function webAddress(raw: string): string | null {
		if (!/^https:\/\//i.test(raw) || !URL.canParse(raw)) return null;
		const url = new URL(raw);
		return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
	}
</script>

{#snippet content(tokens: Token[], depth: number)}
	{#each tokens as token, i (i)}
		{@const children = 'tokens' in token ? (token.tokens ?? []) : []}
		{#if depth > 12}
			{token.raw}
		{:else if token.type === 'heading'}
			<h3>{@render content(children, depth + 1)}</h3>
		{:else if token.type === 'list'}
			<svelte:element this={token.ordered ? 'ol' : 'ul'}>
				{#each token.items as item, j (j)}
					<li>{@render content(item.tokens, depth + 1)}</li>
				{/each}
			</svelte:element>
		{:else if token.type === 'paragraph'}
			<p>{@render content(children, depth + 1)}</p>
		{:else if token.type === 'strong'}
			<strong>{@render content(children, depth + 1)}</strong>
		{:else if token.type === 'em'}
			<em>{@render content(children, depth + 1)}</em>
		{:else if token.type === 'del'}
			<del>{@render content(children, depth + 1)}</del>
		{:else if token.type === 'blockquote'}
			<blockquote>{@render content(children, depth + 1)}</blockquote>
		{:else if token.type === 'code'}
			<pre><code>{token.text}</code></pre>
		{:else if token.type === 'codespan'}
			<code>{token.text}</code>
		{:else if token.type === 'br'}
			<br />
		{:else if token.type === 'link'}
			{@const href = webAddress(token.href)}
			{#if href}
				<a {href} target="_blank" rel="noopener noreferrer">{token.text || href}</a>
			{:else}
				{token.text}
			{/if}
		{:else if token.type === 'text' && children.length}
			{@render content(children, depth + 1)}
		{:else if token.type === 'hr'}
			<hr />
		{:else if token.type !== 'space' && token.type !== 'def'}
			{'text' in token ? token.text : token.raw}
		{/if}
	{/each}
{/snippet}

<div class="body">
	{#if parsed}
		{@render content(parsed, 0)}
	{:else}
		<p class="whitespace-pre-wrap">
			{#each body.split(addresses) as part, index (index)}{@const href =
					index % 2 ? webAddress(part) : null}{#if href}<a
						{href}
						target="_blank"
						rel="noopener noreferrer">{part}</a
					>{:else}{part}{/if}{/each}
		</p>
	{/if}
</div>

<style>
	.body {
		font-size: 0.96rem;
		line-height: 1.65;
		overflow-wrap: anywhere;
	}
	.body > :global(* + *) {
		margin-top: 0.65rem;
	}
	h3 {
		font-weight: 650;
	}
	h3:not(:first-child) {
		margin-top: 1rem;
	}
	.body :global(ul),
	.body :global(ol) {
		padding-inline-start: 1.3rem;
	}
	.body :global(ul) {
		list-style: disc;
	}
	.body :global(ol) {
		list-style: decimal;
	}
	li + li {
		margin-top: 0.28rem;
	}
	li::marker {
		color: var(--news-accent);
	}
	a {
		color: var(--news-accent);
		text-decoration: underline;
		text-underline-offset: 0.15em;
	}
	code {
		font-size: 0.9em;
		border-radius: 0.2rem;
		background: var(--paper-deep);
		padding: 0.08rem 0.25rem;
	}
	pre {
		white-space: pre-wrap;
	}
	blockquote {
		padding-inline-start: 1rem;
		border-inline-start: 2px solid var(--line);
	}
	hr {
		border-color: var(--line);
	}
</style>
