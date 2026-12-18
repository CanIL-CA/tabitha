<script lang="ts">
	import { Footer } from '#lib/index.js'
	import SidebarContainer from '#lib/SidebarContainer.svelte'
	import type { LayoutProps } from './$types'

	let { children }: LayoutProps = $props()
</script>

<SidebarContainer>
	{#if children}
		{@render children()}
	{/if}
	
	<Footer />
</SidebarContainer>