<script lang="ts">
	import { page } from '$app/state';
	let { data, children } = $props();
	const reportLink = $derived(
		'mailto:info@slim-it.de?subject=' +
			encodeURIComponent('Inhalt melden: ' + page.url.pathname) +
			'&body=' +
			encodeURIComponent(
				'Betroffene Seite: ' + page.url.origin + page.url.pathname + '\nBegründung:\n'
			)
	);
</script>

<div class="mx-auto w-full max-w-4xl px-4 py-8 sm:px-7">
	{@render children()}
	<footer class="mt-10 border-t border-stone-300 pt-5 text-sm">
		<nav aria-label="Blogkontakt" class="flex flex-wrap gap-x-5 gap-y-2">
			<a href={'/blogs/' + data.blog.slug + '#impressum'} class="underline">Blog-Impressum</a>
			<a href={reportLink} class="underline">Inhalt beim Plattformbetreiber melden</a>
			<a href="/impressum" class="underline">Plattform-Impressum</a>
		</nav>
	</footer>
</div>
