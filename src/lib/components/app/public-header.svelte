<script lang="ts">
	import LightSwitch from './light-switch.svelte';
	import LocaleSwitcher from './locale-switcher.svelte';
	import Logo from './logo.svelte';
</script>

<header>
	<nav class="mx-auto flex h-14 max-w-4xl items-center px-4">
		<Logo />
		<div class="ms-auto flex items-center gap-1">
			<LocaleSwitcher compact />
			<LightSwitch />
		</div>
	</nav>
</header>
