<script lang="ts">
	let { data, form } = $props();
</script>

<svelte:head
	><title>Newsletter abbestellen · Akribos</title><meta
		name="robots"
		content="noindex, nofollow"
	/><meta name="referrer" content="strict-origin" /></svelte:head
>
<main class="mx-auto w-full max-w-xl px-4 py-10">
	<h1 class="text-2xl font-semibold">Newsletter abbestellen</h1>
	{#if form?.done}
		<p class="mt-3" role="status">
			Die Abmeldung ist abgeschlossen. Dieses Abonnement erhält keine weiteren Newsletter.
		</p>
	{:else if !data.valid || form?.error}
		<p class="mt-3">Bitte öffne den vollständigen Abmeldelink aus deiner E-Mail.</p>
	{:else}
		<p class="my-3">
			Möchtest du den Akribos-Newsletter für das mit diesem Link verknüpfte Abonnement abbestellen?
		</p>
		<form method="POST">
			<button class="rounded-md bg-accent-700 px-4 py-2 font-semibold text-white"
				>Newsletter abbestellen</button
			>
		</form>
	{/if}
</main>
