<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Download, Globe, Info, LogOut, User as UserIcon } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { auth } from '#lib/auth.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { pendingChanges, unsyncedChanges } from '#lib/pending-changes.svelte.js';
	import { pwa } from '#lib/pwa/pwa.svelte.js';
	import ConfirmDialog from './confirm-dialog.svelte';
	import FormatDialog from './format-dialog.svelte';
	import LightSwitch from './light-switch.svelte';
	import Logo from './logo.svelte';

	/** `status` is where the connectivity/sync indicator goes (bananasplit#56). */
	let { status }: { status?: Snippet } = $props();

	let confirmSignOut = $state(false);
	let formatOpen = $state(false);

	// Signing out deletes the device's copy, so unsynced changes need an explicit decision.
	function signOut() {
		if (pendingChanges.count > 0) confirmSignOut = true;
		else goto('/sign-out');
	}

	const initials = $derived(
		(auth.user?.name || auth.user?.email || '?')
			.split(/\s+/)
			.map((part) => part[0])
			.join('')
			.slice(0, 2)
			.toUpperCase()
	);
</script>

<header class="border-b">
	<nav class="mx-auto flex h-14 max-w-4xl items-center gap-2 px-4">
		<Logo />
		<Button variant="ghost" href="/groups" class="ml-2">Groups</Button>
		<div class="ml-auto flex items-center gap-1">
			{@render status?.()}
			<LightSwitch />
			{#if auth.user}
				<DropdownMenu.DropdownMenu>
					<DropdownMenu.DropdownMenuTrigger>
						{#snippet child({ props })}
							<Button {...props} variant="ghost" size="icon" aria-label="User menu">
								<span class="text-sm font-semibold">{initials}</span>
							</Button>
						{/snippet}
					</DropdownMenu.DropdownMenuTrigger>
					<DropdownMenu.DropdownMenuContent align="end" class="w-56">
						<DropdownMenu.DropdownMenuLabel class="truncate">
							{auth.user.name}
							<span class="block truncate text-xs font-normal text-muted-foreground">
								{auth.user.email}
							</span>
						</DropdownMenu.DropdownMenuLabel>
						<DropdownMenu.DropdownMenuSeparator />
						<DropdownMenu.DropdownMenuItem onSelect={() => goto('/account')}>
							<UserIcon /> Account
						</DropdownMenu.DropdownMenuItem>
						<DropdownMenu.DropdownMenuItem onSelect={() => (formatOpen = true)}>
							<Globe /> Regional format
						</DropdownMenu.DropdownMenuItem>
						<DropdownMenu.DropdownMenuItem onSelect={() => goto('/landing')}>
							<Info /> About bananasplit
						</DropdownMenu.DropdownMenuItem>
						{#if pwa.canInstall}
							<DropdownMenu.DropdownMenuItem onSelect={() => pwa.install()}>
								<Download /> Install app
							</DropdownMenu.DropdownMenuItem>
						{:else if pwa.showIosHint}
							<DropdownMenu.DropdownMenuItem onSelect={() => (pwa.iosHintOpen = true)}>
								<Download /> Add to Home Screen
							</DropdownMenu.DropdownMenuItem>
						{/if}
						<DropdownMenu.DropdownMenuItem onSelect={signOut}>
							<LogOut /> Sign out
						</DropdownMenu.DropdownMenuItem>
					</DropdownMenu.DropdownMenuContent>
				</DropdownMenu.DropdownMenu>
			{/if}
		</div>
	</nav>
</header>

<FormatDialog bind:open={formatOpen} />

<ConfirmDialog
	bind:open={confirmSignOut}
	title="Sign out with unsynced changes?"
	description="{unsyncedChanges(pendingChanges.count)} on this device {pendingChanges.count === 1
		? 'has'
		: 'have'} not reached the server. Signing out discards {pendingChanges.count === 1
		? 'it'
		: 'them'} for good."
	confirmLabel="Discard and sign out"
	cancelLabel="Stay signed in"
	onConfirm={() => goto('/sign-out')}
/>
