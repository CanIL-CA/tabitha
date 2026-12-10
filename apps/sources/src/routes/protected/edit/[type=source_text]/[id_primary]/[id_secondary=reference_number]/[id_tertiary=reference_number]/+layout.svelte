<script lang="ts">
	import { Footer } from '#lib/index.js'
	import SidebarContainer from '#lib/SidebarContainer.svelte'
	import { format_reference } from '@tabitha/domain/format'
	import type { LayoutProps } from './$types'

	let { data, children }: LayoutProps = $props()

	let current = $derived(data.nav_data.current)
</script>

<svelte:head>
	<title>Edit {format_reference(current)} - TaBiThA Sources</title>
</svelte:head>

<SidebarContainer>
	{#if children}
		{@render children()}
	{/if}
	
	<Footer />
</SidebarContainer>