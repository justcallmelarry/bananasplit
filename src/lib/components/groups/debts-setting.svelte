<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { toast } from 'svelte-sonner';
	import { setPairwiseDebts } from '#lib/api/groups.js';
	import InfoHint from '#lib/components/app/info-hint.svelte';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { isNetworkError } from '#lib/pb-errors.js';

	/**
	 * Unsimplified debts (bananasplit#170): how the balances page suggests payments, the same for
	 * everyone in the group. Saved as soon as it is switched, apart from the form above it.
	 */
	let {
		groupId,
		pairwise,
		onSaved
	}: { groupId: string; pairwise: boolean; onSaved: () => unknown } = $props();

	let saving = $state(false);

	async function save(on: boolean) {
		saving = true;
		try {
			await setPairwiseDebts(groupId, on);
			await onSaved();
			toast.success(m('DebtsSetting.saved'));
		} catch (err) {
			toast.error(isNetworkError(err) ? m('SettingsPage.network') : m('DebtsSetting.failed'));
		} finally {
			saving = false;
		}
	}
</script>

<div class="mt-4 border-t pt-4">
	<OnlineOnly reason={m('DebtsSetting.offline')} note>
		{#snippet children({ disabled })}
			<div class="flex items-start gap-3" data-testid="debts-setting">
				<Switch
					id="pairwise-debts"
					class="mt-0.5"
					checked={pairwise}
					disabled={disabled || saving}
					onCheckedChange={save}
				/>
				<div class="flex flex-col gap-1">
					<div class="flex items-center gap-1">
						<Label for="pairwise-debts">{m('DebtsSetting.pairwise')}</Label>
						<InfoHint label={m('DebtsSetting.noteLabel')} text={m('DebtsSetting.note')} />
					</div>
					<p class="text-sm text-muted-foreground">{m('DebtsSetting.pairwiseHint')}</p>
				</div>
			</div>
		{/snippet}
	</OnlineOnly>
</div>
