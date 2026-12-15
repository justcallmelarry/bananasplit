<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import type { Snippet } from 'svelte';
	import { Download, Globe, Info, Languages, LogOut, User as UserIcon } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { auth } from '#lib/auth.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { pendingChanges, unsyncedChanges } from '#lib/pending-changes.svelte.js';
	import { pwa } from '#lib/pwa/pwa.svelte.js';
	import { APP_VERSION, releaseNotesUrl } from '#lib/version.js';
	import ConfirmDialog from './confirm-dialog.svelte';
	import FormatDialog from './format-dialog.svelte';
	import LightSwitch from './light-switch.svelte';
	import LocaleDialog from './locale-dialog.svelte';
	import Logo from './logo.svelte';

	/** `status` is where the connectivity/sync indicator goes (bananasplit#56). */
	let { status }: { status?: Snippet } = $props();

	let confirmSignOut = $state(false);
	let formatOpen = $state(false);
	let localeOpen = $state(false);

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
	<nav class="mx-auto flex h-14 max-w-4xl items-center gap-1 px-4 sm:gap-2">
		<Logo />
		<Button variant="ghost" href="/groups" class="sm:ms-2">{m('Navbar.groups')}</Button>
		<div class="ms-auto flex items-center gap-1">
			{@render status?.()}
			<LightSwitch />
			{#if auth.user}
				<DropdownMenu.DropdownMenu>
					<DropdownMenu.DropdownMenuTrigger>
						{#snippet child({ props })}
							<Button
								{...props}
								variant="ghost"
								size="icon"
								aria-label={m('Navbar.userMenu')}
								data-testid="user-menu"
							>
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
							<UserIcon />
							{m('Navbar.account')}
						</DropdownMenu.DropdownMenuItem>
						<DropdownMenu.DropdownMenuItem
							onSelect={() => (localeOpen = true)}
							data-testid="language-menu-item"
						>
							<Languages />
							{m('Navbar.language')}
						</DropdownMenu.DropdownMenuItem>
						<DropdownMenu.DropdownMenuItem onSelect={() => (formatOpen = true)}>
							<Globe />
							{m('Navbar.regionalFormat')}
						</DropdownMenu.DropdownMenuItem>
						<DropdownMenu.DropdownMenuItem onSelect={() => goto('/landing')}>
							<Info />
							{m('Navbar.about')}
						</DropdownMenu.DropdownMenuItem>
						{#if pwa.canInstall}
							<DropdownMenu.DropdownMenuItem onSelect={() => pwa.install()}>
								<Download />
								{m('Navbar.install')}
							</DropdownMenu.DropdownMenuItem>
						{:else if pwa.showIosHint}
							<DropdownMenu.DropdownMenuItem onSelect={() => (pwa.iosHintOpen = true)}>
								<Download />
								{m('Navbar.addToHomeScreen')}
							</DropdownMenu.DropdownMenuItem>
						{/if}
						<DropdownMenu.DropdownMenuItem onSelect={signOut}>
							<LogOut />
							{m('Navbar.signOut')}
						</DropdownMenu.DropdownMenuItem>
						<DropdownMenu.DropdownMenuSeparator />
						{#if import.meta.env.DEV}
							<DropdownMenu.DropdownMenuLabel
								class="text-xs font-normal text-muted-foreground"
								data-testid="app-version"
							>
								{m('Navbar.version', { version: `v${APP_VERSION}-dev` })}
							</DropdownMenu.DropdownMenuLabel>
						{:else}
							<DropdownMenu.DropdownMenuItem class="text-xs text-muted-foreground">
								{#snippet child({ props })}
									<a
										{...props}
										href={releaseNotesUrl(APP_VERSION)}
										target="_blank"
										rel="noopener noreferrer"
										aria-label={m('Navbar.versionReleaseNotesLabel', {
											version: `v${APP_VERSION}`
										})}
										data-testid="app-version"
									>
										{m('Navbar.versionReleaseNotes', { version: `v${APP_VERSION}` })}
									</a>
								{/snippet}
							</DropdownMenu.DropdownMenuItem>
						{/if}
					</DropdownMenu.DropdownMenuContent>
				</DropdownMenu.DropdownMenu>
			{/if}
		</div>
	</nav>
</header>

<FormatDialog bind:open={formatOpen} />
<LocaleDialog bind:open={localeOpen} />

<ConfirmDialog
	bind:open={confirmSignOut}
	title={m('Navbar.signOutTitle')}
	description={m('Navbar.signOutDescription', {
		count: pendingChanges.count,
		changes: unsyncedChanges(pendingChanges.count)
	})}
	confirmLabel={m('Navbar.discard')}
	cancelLabel={m('Navbar.stay')}
	onConfirm={() => goto('/sign-out')}
/>
