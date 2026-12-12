// Docker and Coolify use the same direct command, without a shell or curl.
try {
	const response = await fetch(`http://127.0.0.1:${process.env.PORT || 3000}/healthz`, {
		signal: AbortSignal.timeout(4000),
		redirect: 'error'
	});
	process.exit(response.ok ? 0 : 1);
} catch {
	process.exit(1);
}
