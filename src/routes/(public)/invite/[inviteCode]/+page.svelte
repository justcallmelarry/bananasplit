<script lang="ts">
	import { page } from '$app/state';
</script>

<svelte:head><title>Invitation · bananasplit</title></svelte:head>

<h1 class="text-2xl font-bold tracking-tight">Join a group</h1>
<p class="mt-2 text-muted-foreground">
	Invite <code>{page.params.inviteCode}</code>. Invite links come in bananasplit#19.
</p>
