<script lang="ts">
	import { Header, Footer, Settings } from '#lib/index.js'
	import Navigation from '#lib/Navigation.svelte'
	import SidebarContainer from '#lib/SidebarContainer.svelte'
	import Icon from '@iconify/svelte'
	import { format_reference } from '@tabitha/domain/format'
	import type { LayoutProps } from './$types'

	let { data, children }: LayoutProps = $props()

	let nav_data = $derived(data.nav_data)
	let current = $derived(nav_data.current)
</script>

<svelte:head>
	<title>{format_reference(current)} - TaBiThA Sources</title>
</svelte:head>

<SidebarContainer>
	<div class="sticky top-0 z-sticky bg-base-100">
		<Header>
			<div class="flex flex-wrap justify-between ml-5">
				<Navigation {nav_data} />

				<div class="flex gap-2">
					{#if data.user?.permissions.has_protected_access}
						<a
							href="/protected/edit/{current.type}/{current.id_primary}/{current.id_secondary}/{current.id_tertiary}"
							title="Edit"
							class="btn btn-sm px-2"
						>
							<Icon icon="mdi:edit-outline" class="h-5 w-5" />
						</a>
					{/if}
					<Settings />
				</div>
			</div>
		</Header>
	</div>

	<main class="mx-8 mt-4 flex-1">
		{#if children}
			{@render children()}
		{/if}
	</main>
	
	<Footer />
</SidebarContainer>