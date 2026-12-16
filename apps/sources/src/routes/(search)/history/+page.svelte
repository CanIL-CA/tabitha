<script lang="ts">
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
</script>

<div class="pt-2 w-full">
	<div class="prose">
		<h3>Change History</h3>
	</div>

	<ul class="menu">
		{#each data.source_texts as { type, version } (type)}
			<li>
				<a href="/history/{type}" class="flex items-baseline gap-4">
					<span class="text-lg font-semibold">{type}</span>
					<span class="text-xs opacity-75 font-mono">{version}</span>
				</a>
			</li>
		{/each}
	</ul>
</div>
