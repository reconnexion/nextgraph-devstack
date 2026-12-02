<!-- vim: expandtab ts=2 sts=2
  Modal window to edit the settings document of a service. There is one input per
  property, except for those starting with "_": they belong to the plugin and are
  only displayed. Among those, _status is a message, which is an error if the
  service failed.
  If the service is activated, the plugin is told about the changes and the window
  closes once the service is established. Otherwise the plugin is not involved,
  its message is hidden as outdated, and the window closes once saved.
-->
<script lang="ts">
  import { onMount } from 'svelte'
  import { ngSession } from '@ng-org/orm'
  import { type ServiceUserStatus } from '../types'

  let { service_name, settings_nuri, activated, initial_status, onclose }: {
    service_name: string,
    settings_nuri: string,
    activated: boolean,
    initial_status?: ServiceUserStatus,
    onclose: () => void,
  } = $props()

  const PREFIX = 'did:ng:z:'
  const XSD = 'http://www.w3.org/2001/XMLSchema#'

  type Field = {
    subject: string,
    name: string,
    datatype?: string,
    value: string,
    stored: string,  // value in the document
  }

  let fields: Field[] = $state([])
  let busy = $state(true)
  // Updated on each submission:
  // svelte-ignore state_referenced_locally
  let status = $state(initial_status)
  let error: string | null = $state(null)

  const read_only = (field: Field) => field.name.startsWith('_')
  let message = $derived(fields.find((f) => f.name === '_status')?.value)
  let failed = $derived(status === 'Failed')

  async function load() {
    const { ng, session } = await ngSession
    const res = await ng.sparql_query(
      session.session_id, 'SELECT ?s ?p ?o WHERE { ?s ?p ?o }', undefined, settings_nuri)
    fields = res.results.bindings
      .filter((b: any) => b.p.value.startsWith(PREFIX))
      .map((b: any) => ({
        subject: b.s.value,
        name: b.p.value.slice(PREFIX.length),
        datatype: b.o.datatype,
        value: b.o.value,
        stored: b.o.value,
      }))
      // The plugin's fields last:
      .sort((a: Field, b: Field) =>
        Number(read_only(a)) - Number(read_only(b)) || a.name.localeCompare(b.name))
  }

  async function save() {
    const changed = fields.filter((f) => !read_only(f) && f.value !== f.stored)
    if (changed.length === 0) return
    const updates = changed.map((f) => {
      if (f.datatype === XSD + 'integer' && !/^[+-]?\d+$/.test(f.value)) {
        throw new Error(`${f.name} must be an integer`)
      }
      const triple = `<${f.subject}> <${PREFIX}${f.name}>`
      const datatype = f.datatype ? `^^<${f.datatype}>` : ''
      return `DELETE WHERE { ${triple} ?o } ; ` +
        `INSERT DATA { ${triple} ${JSON.stringify(f.value)}${datatype} }`
    })
    const { ng, session } = await ngSession
    await ng.sparql_update(session.session_id, updates.join(' ; '), settings_nuri)
  }

  // Run `f`, showing its error if any:
  async function run(f: () => Promise<void>) {
    busy = true
    error = null
    try {
      await f()
    } catch (e) {
      console.error('SettingsEditor: ', e)
      error = String(e)
    } finally {
      busy = false
    }
  }

  function submit(event: SubmitEvent) {
    event.preventDefault()  // do not reload the page
    run(async () => {
      await save()
      if (!activated) {
        onclose()
        return
      }
      const { ng, session } = await ngSession
      status = await ng.service_plugin_settings_changed(session.session_id, service_name)
      if (status === 'Established') {
        onclose()
        return
      }
      await load()
    })
  }

  onMount(() => { run(load) })
</script>

<div class="modal modal-open" role="dialog" aria-modal="true">
  <div class="modal-box">
    <h3 class="text-lg font-bold">Settings of {service_name}</h3>
    <form class="flex flex-col gap-3 pt-4" onsubmit={submit}>
      {#each fields as field}
        {#if field.name === '_status'}
          <!-- Displayed below -->
        {:else if read_only(field)}
          <div>
            <div class="text-sm text-base-content/60">{field.name}</div>
            <div class="break-words">{field.value}</div>
          </div>
        {:else}
          <label class="flex flex-col gap-1">
            <span class="text-sm text-base-content/60">{field.name}</span>
            <input type="text" class="input w-full" bind:value={field.value} />
          </label>
        {/if}
      {:else}
        {#if !busy}<p class="text-base-content/60 italic">No settings yet.</p>{/if}
      {/each}

      {#if !activated}
        <!-- Nothing to report -->
      {:else if status === 'Dirty'}
        <div role="status" class="alert alert-soft alert-warning">
          <span>The service has not looked at these settings yet.</span>
        </div>
      {:else if message}
        <div role={failed ? 'alert' : 'status'}
             class="alert alert-soft {failed ? 'alert-error' : 'alert-info'}">
          <span>{message}</span>
        </div>
      {/if}

      {#if busy}
        <div class="flex items-center gap-2 text-base-content/60">
          <span class="loading loading-spinner loading-sm"></span> Please wait…
        </div>
      {/if}
      {#if error !== null}
        <div role="alert" class="alert alert-error">
          <span>{error}</span>
        </div>
      {/if}

      <div class="modal-action">
        <button type="button" class="btn" onclick={onclose}>Cancel</button>
        <button type="submit" class="btn btn-primary" disabled={busy || fields.length === 0}>
          {activated ? 'Submit' : 'Save'}
        </button>
      </div>
    </form>
  </div>
</div>
