<!-- vim: expandtab ts=2 sts=2
  Get the list of available services and display it as a menu with a toggle to
  activate/deactivate, as well as a link to edit the configuration if the service is
  known.
-->
<script lang="ts">
  import { ngSession } from '@ng-org/orm'
  import { type AvailableService } from '../types'
  import SettingsEditor from './SettingsEditor.svelte'

  let { services = $bindable() } = $props()

  async function fetch_services() {
    console.log("Fetching services")
    const { ng, session } = await ngSession
    const srvs: AvailableService[] = await ng.service_plugin_list(session.session_id)
    console.log("Services: ", srvs)
    services = srvs  // triggers parent
    return srvs
  }

  /* Fetch at startup, and refetch whenever services is reset to null: */
  let services_prom = $derived(
    services === null ? fetch_services() : Promise.resolve(services))

  async function set_activated(i: number, activated: boolean) {
    const { ng, session } = await ngSession
    try {
      const srv = $state.snapshot(services[i])
      await ng.service_plugin_set_activated(session.session_id, srv.service_name, activated)
    } catch (e) {
      console.error('set_activated: ', e)
    }
    // Even after an error, as ngd may have applied part of the change:
    try {
      await fetch_services()
    } catch (e) {
      console.error('fetch_services: ', e)
    }
  }

  // Name of the service whose settings are being edited:
  let editing: string | null = $state(null)

  async function edit_settings(event: MouseEvent, service_name: string, settings_nuri: string) {
    event.preventDefault()  // leave the URL alone
    const { ng, session } = await ngSession
    try {
      // TODO
      editing = service_name
    } catch (e) {
      console.error('fetch_services: ', e)
    }
  }
</script>

{#await services_prom}
  <p>Loading list of services…</p>
{:then srvs}
  {#if srvs.length === 0}
    <p class="text-base-content/60 italic">No service found on this broker.</p>
  {:else}
    <div class="flex items-center gap-2 text-base-content/60">
      Got {srvs.length} service{#if srvs.length > 1}s{/if}.
    </div>
    {#each srvs as srv, i}
      <p>
        <span style="color: {srv.serving ? 'black' : 'grey'}">
          {srv.service_name}
        </span>
        <button disabled={srv.activated} onclick={() => set_activated(i, true)}>
          Activate
        </button>
        <button disabled={!srv.activated} onclick={() => set_activated(i, false)}>
          Deactivate
        </button>
        {#if srv.activated && srv.settings_nuri}
          <a href="#settings" onclick={(e) => edit_settings(e, srv.service_name, srv.settings_nuri)}>
            edit
          </a>
        {/if}
      </p>
      {#if editing === srv.service_name && srv.activated && srv.settings_nuri}
        <SettingsEditor service_name={srv.service_name} settings_nuri={srv.settings_nuri} />
      {/if}
    {/each}
  {/if}
{:catch err}
  <div role="alert" class="alert alert-error">
    <span>Error: {String(err)}</span>
  </div>
{/await}
