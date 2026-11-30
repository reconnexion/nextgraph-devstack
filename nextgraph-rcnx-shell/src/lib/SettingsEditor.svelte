<!-- vim: expandtab ts=2 sts=2
  Edit the settings document of a service, and tell the plugin about it.
  There is one input per property; those starting with "_" belong to the plugin
  and are read-only.
-->
<script lang="ts">
  import { onMount } from 'svelte'
  import { ngSession } from '@ng-org/orm'

  let { service_name, settings_nuri }:
    { service_name: string, settings_nuri: string } = $props()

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
  let answer: string | null = $state(null)
  let error: string | null = $state(null)

  const read_only = (field: Field) => field.name.startsWith('_')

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
    answer = null
    run(async () => {
      await save()
      const { ng, session } = await ngSession
      const resp = await ng.service_plugin_call(
        session.session_id, service_name, { method: 'settingsSubmitted' })
      answer = JSON.stringify(resp)
      await load()
    })
  }

  onMount(() => { run(load) })
</script>

<p>Settings of {service_name}</p>
<form onsubmit={submit}>
  {#each fields as field}
    <p>
      <label>
        {field.name}
        <input type="text" readonly={read_only(field)} disabled={read_only(field)}
          bind:value={field.value} />
      </label>
    </p>
  {:else}
    {#if !busy}<p>No settings yet.</p>{/if}
  {/each}
  <button type="submit" disabled={busy || fields.length === 0}>
    Submit
  </button>
</form>
{#if busy}
  <p>Please wait…</p>
{/if}
{#if answer !== null}
  <p>Answer: <code>{answer}</code></p>
{/if}
{#if error !== null}
  <p role="alert">{error}</p>
{/if}
