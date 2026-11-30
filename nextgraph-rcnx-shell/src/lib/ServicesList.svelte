<!-- vim: expandtab ts=2 sts=2
  Get the list of available services and display it as a menu with a toggle to
  activate/deactivate, as well as a link to edit the configuration if the service is
  known.
-->
<script lang="ts">
  import { ngSession } from '@ng-org/orm'
  import { type AvailableService } from '../types'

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

  async function activate_service(i: number) {
    const { ng, session } = await ngSession
    try {
      const srv = $state.snapshot(services[i])
      await ng.service_plugin_set_activated(session.session_id, srv.service_name, true)
    } catch (e) {
      console.error('activate_service: ', e)
    }
  }

  async function deactivate_service(i: number) {
    const { ng, session } = await ngSession
    try {
      const srv = $state.snapshot(services[i])
      await ng.service_plugin_set_activated(session.session_id, srv.service_name, false)
    } catch (e) {
      console.error('deactivate_service: ', e)
    }
  }

  async function config_service(i: number) {
    console.warn('TODO: config_service')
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
        <button disabled={srv.activated} onclick={() => activate_service(i)}>
          Activate
        </button>
        <button disabled={!srv.activated} onclick={() => deactivate_service(i)}>
          Deactivate
        </button>
        <button disabled={!srv.activated} onclick={() => config_service(i)}>
          Configure
        </button>
      </p>
    {/each}
  {/if}
{:catch err}
  <div role="alert" class="alert alert-error">
    <span>Error: {String(err)}</span>
  </div>
{/await}
