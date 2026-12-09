<script lang="ts">
	import LightSwitch from './light-switch.svelte';
	import Logo from './logo.svelte';
</script>

<header>
	<nav class="mx-auto flex h-14 max-w-4xl items-center px-4">
		<Logo />
		<div class="ml-auto"><LightSwitch /></div>
	</nav>
</header>
