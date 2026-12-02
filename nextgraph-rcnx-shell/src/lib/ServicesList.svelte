<!-- vim: expandtab ts=2 sts=2
  Get the list of available services and display it as a menu with a toggle to
  activate/deactivate, as well as a link to edit the configuration if the service is
  known.
-->
<script lang="ts">
  import { onMount } from 'svelte'
  import { ngSession } from '@ng-org/orm'
  import { type AvailableService, type ServiceUserStatus } from '../types'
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

  // Nothing tells us when a plugin changes a status, so poll:
  const REFRESH_MS = 5_000
  onMount(() => {
    const timer = setInterval(() => {
      fetch_services().catch((e) => console.error('fetch_services: ', e))
    }, REFRESH_MS)
    return () => clearInterval(timer)
  })

  // Why the last (de)activation failed, if it did:
  let activation_error: string | null = $state(null)

  async function set_activated(i: number, activated: boolean) {
    const { ng, session } = await ngSession
    const srv = $state.snapshot(services[i])
    activation_error = null
    try {
      await ng.service_plugin_set_activated(session.session_id, srv.service_name, activated)
    } catch (e) {
      console.error('set_activated: ', e)
      const action = activated ? 'activate' : 'deactivate'
      activation_error = `Could not ${action} ${srv.service_name}. ${String(e)}`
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

  async function close_editor() {
    editing = null
    // The status of the service may have changed:
    try {
      await fetch_services()
    } catch (e) {
      console.error('fetch_services: ', e)
    }
  }

  // How the link to the editor looks. The status matters only once activated:
  function edit_link(activated: boolean, status: ServiceUserStatus | undefined) {
    if (!activated) return { label: 'settings', style: 'link-neutral opacity-60' }
    switch (status) {
      case 'Established': return { label: '✓ ok', style: 'link-success' }
      case 'Acknowledged': return { label: 'processing', style: 'link-info', busy: true }
      default: return { label: '⚠ configure', style: 'link-warning' }
    }
  }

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

{#if activation_error !== null}
  <div role="alert" class="alert alert-error">
    <span class="grow">{activation_error}</span>
    <button class="btn btn-xs" onclick={() => activation_error = null}>Dismiss</button>
  </div>
{/if}

{#await services_prom}
  <div class="flex items-center gap-2 text-base-content/60">
    <span class="loading loading-spinner loading-sm"></span> Loading list of services…
  </div>
{:then srvs}
  {#if srvs.length === 0}
    <p class="text-base-content/60 italic">No service found on this broker.</p>
  {:else}
    <div class="flex items-center gap-2 text-base-content/60">
      Got {srvs.length} service{#if srvs.length > 1}s{/if}.
    </div>
    <div class="flex flex-col gap-2">
      {#each srvs as srv, i}
        <div class="flex items-center gap-3 rounded-lg border border-base-300 px-3 py-2">
          <span class="grow" class:text-base-content={srv.serving}
                class:text-gray-400={!srv.serving}>
            {srv.service_name}
          </span>
          {#if srv.settings_nuri && editing !== srv.service_name}
            {@const link = edit_link(srv.activated, srv.status)}
            <a class="link text-sm {link.style}" href="#settings"
               onclick={(e) => edit_settings(e, srv.service_name, srv.settings_nuri)}>
              {#if link.busy}<span class="loading loading-dots loading-xs align-middle"></span>{/if}
              {link.label}
            </a>
          {/if}
          <button class="btn btn-xs btn-secondary" disabled={srv.activated}
                  onclick={() => set_activated(i, true)}>
            Activate
          </button>
          <button class="btn btn-xs btn-error btn-outline" disabled={!srv.activated}
                  onclick={() => set_activated(i, false)}>
            Deactivate
          </button>
        </div>
        {#if editing === srv.service_name && srv.settings_nuri}
          <SettingsEditor service_name={srv.service_name} settings_nuri={srv.settings_nuri}
                          activated={srv.activated} initial_status={srv.status}
                          onclose={close_editor} />
        {/if}
      {/each}
    </div>
  {/if}
{:catch err}
  <div role="alert" class="alert alert-error">
    <span>{String(err)}</span>
  </div>
{/await}
