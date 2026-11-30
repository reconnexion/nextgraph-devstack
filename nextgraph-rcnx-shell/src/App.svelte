<!-- vim: expandtab ts=2 sts=2
Objective: Show case the workflow when a Nextgraph user activate and configure
the activitypub service.
-->
<script lang="ts">
  /* Init NG */
  import { init, ng } from "@ng-org/web"
  import { initNg } from "@ng-org/orm"
  import { type AvailableService } from './types'
  console.log("Init NG...")
  init((event: any) => {
    initNg(ng, event.session)
  }, true, [])

  /* List of Services */
  import ServicesList from './lib/ServicesList.svelte'
  //import { type AvailableService } from './types'
  //let apConfig: APConfig | null = $state(null)

  let services: AvailableService[] | null = $state(null)

</script>

<div class="min-h-screen bg-base-200">
  <div class="max-w-3xl mx-auto px-4 py-8 sm:py-12 flex flex-col gap-5">
    <header class="mb-3 text-center">
      <h1 class="text-3xl sm:text-4xl font-bold tracking-tight">
        NextGraph <span class="text-primary">Shell</span>
      </h1>
    </header>

    <section id="services" class="card bg-base-100 shadow-md">
      <div class="card-body gap-4">
        <h2 class="card-title">Services</h2>
        <ServicesList bind:services={services} />
      </div>
    </section>

    <section id="main-page" class="card bg-base-100 shadow-md">
      <div class="card-body">
        <p class="text-base-content/60 italic">Here soon: the rest of the shell.</p>
      </div>
    </section>
  </div>
</div>
