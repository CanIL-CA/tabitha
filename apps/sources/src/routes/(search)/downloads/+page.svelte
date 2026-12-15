<script lang="ts">
	import Icon from '@iconify/svelte'
	import { SOURCE_TEXT_NAMES } from '@tabitha/domain'
	import { format_datetime } from '@tabitha/domain/format'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
</script>

<div class="prose">
	<h2>Sources downloads</h2>
</div>

<div role="alert" class="alert alert-warning my-4">
	<Icon icon="material-symbols:warning-outline-rounded" class="h-6 w-6" />
	<span>
		Released versions of TBTA can't read these files yet. They download under the same names TBTA uses, such as
		<code>Bible.sqlite</code>, so don't save them over the ones in your TBTA folder.
	</span>
</div>

{#each data.source_texts as { type, current_version, ontology_version, backups } (type)}
	<section class="mt-8">
		<div class="prose">
			<h3>{SOURCE_TEXT_NAMES[type]}</h3>
		</div>

		{#if ontology_version}
			<p class="text-sm opacity-75">Version {current_version} needs Ontology {ontology_version} or newer.</p>
		{/if}

		{#if backups[0]?.version !== current_version}
			<div class="alert alert-info my-3">
				Version {current_version} will be available soon. Check back tomorrow to get these latest updates.
			</div>
		{/if}

		<table class="table">
			<thead>
				<tr>
					<th>Version</th>
					<th>Created</th>
					<th>Size</th>
					<th><span class="sr-only">Download</span></th>
				</tr>
			</thead>

			<tbody>
				{#each backups as { version, created_at, size_mb, url } (version)}
					<tr>
						<td>{version}</td>
						<td>{format_datetime({ date: created_at, ...data })}</td>
						<td>{size_mb} MB</td>
						<td>
							<!-- The link is cross-origin, so the file's Content-Disposition header names the saved file, not this attribute -->
							<a href={url} download aria-label="Download {SOURCE_TEXT_NAMES[type]} {version}" class="btn btn-sm btn-secondary">
								<Icon icon="material-symbols:download-rounded" class="h-5 w-5" />
							</a>
						</td>
					</tr>
				{:else}
					<tr><td colspan="4">No backups available.</td></tr>
				{/each}
			</tbody>
		</table>
	</section>
{/each}
