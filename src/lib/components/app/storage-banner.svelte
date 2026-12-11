<script lang="ts">
	import { repo } from '#lib/repo/index.js';
	import StorageNotice from './storage-notice.svelte';
</script>

<StorageNotice
	evicted={repo.notice === 'evicted'}
	warning={repo.health.warning}
	onDismiss={() => repo.dismissNotice()}
/>
