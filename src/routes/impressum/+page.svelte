<script lang="ts">
	import akribosLicense from '../../../data/fonts/pdf/OFL-Akribos-Text.txt?raw';
	import hebrewLicense from '../../../data/fonts/pdf/OFL-Noto-Sans-Hebrew.txt?raw';

	const fontLicenses = [
		{ name: 'Akribos Text', text: akribosLicense },
		{ name: 'Noto Sans Hebrew', text: hebrewLicense }
	];
</script>

<svelte:head>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="prose-like mx-auto w-full max-w-2xl px-4 py-8">
	<h1 class="mb-6 text-2xl font-semibold">Impressum</h1>

	<section class="mb-8">
		<h2 class="mb-2 text-lg font-semibold">Anbieter gemäß § 5 DDG</h2>
		<p class="text-stone-700 dark:text-stone-300">
			slim-it GmbH<br />
			Bayreuther Straße 5b<br />
			95494 Gesees<br />
			Deutschland
		</p>
		<p class="mt-3 text-stone-700 dark:text-stone-300">
			Geschäftsführer sind Daniel Simon und Mirko Hecky.<br />
			Handelsregister HRB 6908, Amtsgericht Bayreuth<br />
			Umsatzsteuer-Identifikationsnummer DE 322 282 899
		</p>
	</section>

	<section class="mb-8">
		<h2 class="mb-2 text-lg font-semibold">Kontakt</h2>
		<p class="text-stone-700 dark:text-stone-300">
			<a class="text-accent-600 hover:underline dark:text-accent-400" href="mailto:info@slim-it.de"
				>info@slim-it.de</a
			><br />
			<a class="text-accent-600 hover:underline dark:text-accent-400" href="tel:+4992019174270"
				>+49 9201 91742-70</a
			>
		</p>
	</section>

	<section class="mb-8">
		<h2 class="mb-2 text-lg font-semibold">Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV</h2>
		<p class="text-stone-700 dark:text-stone-300">
			Mirko Hecky<br />
			Hosleite 13<br />
			95478 Kemnath
		</p>
	</section>

	<section>
		<h2 class="mb-2 text-lg font-semibold">Urheberrecht</h2>
		<p class="text-stone-700 dark:text-stone-300">
			Jede Bibelübersetzung und jedes Nachschlagewerk auf dieser Seite unterliegt seinem eigenen
			Rechtehinweis; er steht in der jeweiligen Spalte des Lesers. Die Software selbst ist
			quelloffen.
		</p>
		<p class="mt-3 text-stone-700 dark:text-stone-300">
			Apple, das Apple-Logo, iPhone und iPad sind Marken von Apple Inc. App Store ist eine
			Dienstleistungsmarke von Apple Inc. Diese Marken sind in den USA und weiteren Ländern
			eingetragen. Android, Google Play und das Google Play-Logo sind Marken von Google LLC.
		</p>
	</section>

	<section id="schriftlizenzen" class="mt-8 scroll-mt-20">
		<h2 class="mb-2 text-lg font-semibold">Schriftlizenzen</h2>
		<p class="text-stone-700 dark:text-stone-300">
			Unsere Leseschrift Akribos Text basiert auf Source Serif 4 und Gentium Book. Für hebräische
			Texte verwenden wir Noto Sans Hebrew. Beide Schriften stehen unter der SIL Open Font License
			1.1.
		</p>
		{#each fontLicenses as font (font.name)}
			<details class="mt-3">
				<summary
					class="cursor-pointer font-semibold text-accent-700 hover:underline dark:text-accent-300"
				>
					{font.name}
				</summary>
				<p
					lang="en"
					class="mt-2 font-sans text-sm leading-relaxed wrap-anywhere whitespace-pre-line text-stone-700 dark:text-stone-300"
				>
					{font.text}
				</p>
			</details>
		{/each}
	</section>
</main>
