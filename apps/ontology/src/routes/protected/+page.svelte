<script lang="ts">
	import Icon from '@iconify/svelte'
	import AddConceptButton from '#lib/AddConceptButton.svelte'
	import ReviewSuggestedButton from '#lib/ReviewSuggestedButton.svelte'

	let { data } = $props()
</script>

<div class="space-y-6">
	<section>
		<h1 class="text-2xl font-bold mb-2">Ontology Management</h1>
		<p class="text-base-content/70">Manage ontology concepts and how-to entries.</p>
	</section>

	<div class="grid gap-4 md:grid-cols-2">
		<div class="card bg-base-200 shadow-sm border border-base-300 p-5">
			<h2 class="text-lg font-semibold mb-2 flex items-center gap-2">
				<Icon icon="material-symbols:lightbulb-outline" class="w-5 h-5 text-primary" />
				How-To Entries
			</h2>
			<p class="text-sm text-base-content/70 mb-4">
				Suggestions for how to express terms, many of them not in the Ontology. Search for a term to edit its entries.
			</p>
			<div class="flex flex-wrap gap-4">
				<a href="/protected/how_to/create" class="btn btn-accent">
					<Icon icon="material-symbols:add" class="w-4 h-4" />
					{data.user?.permissions.can_update ? 'Add' : 'Suggest'} How-To Entry
				</a>
				<div class="indicator">
					{#if data.how_to_awaiting_approval_count}
						<span title="{data.how_to_awaiting_approval_count} suggested {data.how_to_awaiting_approval_count === 1 ? 'change' : 'changes'} you can approve" class="indicator-item badge badge-sm badge-secondary">{data.how_to_awaiting_approval_count}</span>
					{/if}
					<a href="/protected/how_to/changes" class="btn btn-secondary">
						<Icon icon="material-symbols:published-with-changes" class="w-5 h-5" />
						How-To Changes
					</a>
				</div>
			</div>
		</div>

		<div class="card bg-base-200 shadow-sm border border-base-300 p-5">
			<h2 class="text-lg font-semibold mb-2 flex items-center gap-2">
				<Icon icon="material-symbols:add" class="w-5 h-5 text-accent" />
				Concepts
			</h2>
			<p class="text-sm text-base-content/70 mb-4">
				Create and manage ontology concepts.
			</p>
			<div>
				<AddConceptButton user={data.user!} />
			</div>
		</div>

		<div class="card bg-base-200 shadow-sm border border-base-300 p-5">
			<h2 class="text-lg font-semibold mb-2 flex items-center gap-2">
				<Icon icon="material-symbols:published-with-changes" class="w-5 h-5 text-primary" />
				Changes
			</h2>
			<p class="text-sm text-base-content/70 mb-4">
				{#if data.user?.permissions.can_add}
					View and approve pending changes to the Ontology. Approving changes will make them available in a new downloadable Ontology Version.
				{:else}
					View previous and pending changes to the Ontology.
				{/if}
			</p>
			<div class="flex flex-wrap gap-4">
				{#if data.awaiting_approval_count !== null}
					<ReviewSuggestedButton count={data.awaiting_approval_count} />
				{/if}
				<a href="/protected/changes" title="All Changes" class="btn btn-secondary">
					<Icon icon="material-symbols:published-with-changes" class="w-5 h-5" />
					View All Changes
				</a>
			</div>
		</div>
	</div>
</div>