<script lang="ts">
	import Icon from '@iconify/svelte'
	import { SidebarSlot, set_sidebar_slot } from '#lib/sidebar_context.svelte.js'
	import { fly } from 'svelte/transition'
	import type { Snippet } from 'svelte'

	let { children }: { children: Snippet } = $props()

	const sidebar = new SidebarSlot()
	set_sidebar_slot(sidebar)
</script>

<svelte:window onkeydown={e => e.key === 'Escape' && sidebar.onclose()} />

<div style="grid-template-columns: minmax(0, 1fr) {sidebar.is_open ? '24rem' : '0'};" class="grid transition-[grid-template-columns] duration-200">
	<div class="flex min-h-screen flex-col">
		{@render children()}
	</div>

	<aside class="sticky top-0 h-screen self-start overflow-hidden">
		{#if sidebar.content}
			<div
				transition:fly|global={{ x: '100%', opacity: 1, duration: 200 }}
				class="relative flex h-full w-96 flex-col border-l border-base-300 bg-base-100 shadow-xl"
			>
				<button onclick={sidebar.onclose} class="btn btn-circle btn-ghost btn-sm absolute right-3 top-5">
					<Icon icon="material-symbols:close" class="h-4 w-4" />
				</button>

				<div class="p-4 flex-1 overflow-auto">
					<h3 class="text-2xl font-bold">{sidebar.heading}</h3>

					{@render sidebar.content()}
				</div>
			</div>
		{/if}
	</aside>
</div>
