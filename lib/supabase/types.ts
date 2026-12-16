export type Json = string | number | boolean | null | { [key: string]: Json } | Json[]

// Shape of the `properties.unit_mix` jsonb column (see building-tab.tsx)
export type UnitMix = { type: string; count: number; sf: number | null }[]

export type Database = {
  public: {
    Tables: {
      pmcs: {
        Row: { id: string; name: string; primary_contact_name: string | null; primary_contact_email: string | null; primary_contact_phone: string | null; agreement_start: string | null; fee_structure: string | null; notes: string | null; created_at: string }
        Insert: Partial<Database['public']['Tables']['pmcs']['Row']> & { name: string }
        Update: Partial<Database['public']['Tables']['pmcs']['Row']>
        Relationships: []
      }
      properties: {
        Row: { id: string; name: string; address: string | null; city: string | null; state: string | null; zip: string | null; units_total: number | null; pmc_id: string | null; pms_platform: string | null; acquisition_date: string | null; status: 'active' | 'disposition' | 'watchlist' | 'archived'; archived_at: string | null; archive_reason: string | null; notes: string | null; parcel_number: string | null; year_built: number | null; year_renovated: number | null; gross_sf: number | null; net_rentable_sf: number | null; land_acres: number | null; num_buildings: number | null; num_stories: number | null; parking_total: number | null; parking_covered: number | null; parking_uncovered: number | null; construction_type: string | null; roof_type: string | null; unit_mix: UnitMix | null; pca_report_date: string | null; pca_assessor: string | null; pca_file_path: string | null; pca_file_name: string | null; auto_tasks_exempt: boolean; created_at: string }
        Insert: Partial<Database['public']['Tables']['properties']['Row']> & { name: string }
        Update: Partial<Database['public']['Tables']['properties']['Row']>
        Relationships: [{ foreignKeyName: 'properties_pmc_id_fkey'; columns: ['pmc_id']; isOneToOne: false; referencedRelation: 'pmcs'; referencedColumns: ['id'] }]
      }
      user_profiles: {
        Row: { id: string; full_name: string | null; role: 'partner' | 'analyst' | 'viewer'; created_at: string }
        Insert: { id: string; full_name?: string | null; role?: 'partner' | 'analyst' | 'viewer' }
        Update: Partial<Database['public']['Tables']['user_profiles']['Row']>
        Relationships: []
      }
      contacts: {
        Row: { id: string; full_name: string; initials: string | null; role: string | null; email: string | null; phone: string | null; pmc_id: string | null; color_hex: string | null; created_at: string }
        Insert: Partial<Database['public']['Tables']['contacts']['Row']> & { full_name: string }
        Update: Partial<Database['public']['Tables']['contacts']['Row']>
        Relationships: []
      }
      tasks: {
        Row: {
          id: string; title: string; description: string | null
          property_id: string | null; capex_project_id: string | null; deal_id: string | null
          status: 'inbox' | 'next_action' | 'waiting' | 'blocked' | 'done'
          priority: 'low' | 'medium' | 'high' | 'urgent'
          due_date: string | null; snoozed_until: string | null
          assigned_to: string | null; created_by: string | null; completed_at: string | null
          tags: string[]; blocked_by_task_id: string | null
          recur_freq: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'annually' | 'custom' | null
          recur_interval: number | null; recur_unit: 'days' | 'weeks' | 'months' | null
          recur_end_type: 'never' | 'on' | 'after' | null
          recur_end_date: string | null; recur_end_count: number | null
          recur_count: number; recur_parent_id: string | null
          parent_task_id: string | null
          auto_source: string | null; source_record_id: string | null
          project_id: string | null; follow_up_on: string | null
          created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['tasks']['Row']> & { title: string }
        Update: Partial<Database['public']['Tables']['tasks']['Row']>
        Relationships: []
      }
      projects: {
        Row: {
          id: string; title: string; description: string | null
          property_id: string | null; owner_id: string | null
          status: 'active' | 'on_hold' | 'done'
          start_date: string | null; due_date: string | null
          created_by: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['projects']['Row']> & { title: string }
        Update: Partial<Database['public']['Tables']['projects']['Row']>
        Relationships: []
      }
      task_comments: {
        Row: { id: string; task_id: string; author_id: string | null; body: string; created_at: string }
        Insert: { task_id: string; body: string; author_id?: string | null }
        Update: Partial<Database['public']['Tables']['task_comments']['Row']>
        Relationships: []
      }
      task_contacts: {
        Row: { task_id: string; contact_id: string }
        Insert: { task_id: string; contact_id: string }
        Update: never
        Relationships: []
      }
      task_views: {
        Row: { id: string; user_id: string; name: string; config: Json; sort_order: number; created_at: string | null }
        Insert: Partial<Database['public']['Tables']['task_views']['Row']> & { user_id: string; name: string; config: Json }
        Update: Partial<Database['public']['Tables']['task_views']['Row']>
        Relationships: []
      }
      capex_projects: {
        Row: { id: string; property_id: string; title: string; category: string | null; status: 'planning' | 'approved' | 'in_progress' | 'complete' | 'on_hold' | 'postponed'; priority: 'low' | 'medium' | 'high'; budget: number | null; committed: number | null; actual_spend: number | null; vendor_name: string | null; vendor_contact: string | null; bids_target: number | null; start_date: string | null; target_completion: string | null; actual_completion: string | null; notes: string | null; postponed_at: string | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: Partial<Database['public']['Tables']['capex_projects']['Row']> & { property_id: string; title: string }
        Update: Partial<Database['public']['Tables']['capex_projects']['Row']>
        Relationships: [{ foreignKeyName: 'capex_projects_property_id_fkey'; columns: ['property_id']; isOneToOne: false; referencedRelation: 'properties'; referencedColumns: ['id'] }]
      }
      capex_line_items: {
        Row: { id: string; project_id: string; description: string; vendor: string | null; amount: number; invoice_date: string | null; invoice_number: string | null; status: 'pending' | 'paid'; created_at: string }
        Insert: Partial<Database['public']['Tables']['capex_line_items']['Row']> & { project_id: string; description: string; amount: number }
        Update: Partial<Database['public']['Tables']['capex_line_items']['Row']>
        Relationships: []
      }
      capex_bids: {
        Row: { id: string; project_id: string; vendor_name: string; vendor_email: string | null; vendor_phone: string | null; status: 'requested' | 'received' | 'declined' | 'selected' | 'rejected'; amount: number | null; requested_at: string | null; received_at: string | null; valid_until: string | null; scope_notes: string | null; file_path: string | null; file_name: string | null; created_at: string; updated_at: string }
        Insert: Partial<Database['public']['Tables']['capex_bids']['Row']> & { project_id: string; vendor_name: string }
        Update: Partial<Database['public']['Tables']['capex_bids']['Row']>
        Relationships: [{ foreignKeyName: 'capex_bids_project_id_fkey'; columns: ['project_id']; isOneToOne: false; referencedRelation: 'capex_projects'; referencedColumns: ['id'] }]
      }
      litigation_cases: {
        Row: {
          id: string; property_id: string | null; title: string; litigant: string | null
          case_type: 'lawsuit' | 'eviction' | 'appeal' | 'fair_housing' | 'insurance_claim' | 'demand' | 'other'
          status: 'active' | 'stayed' | 'settlement' | 'closed'
          case_number: string | null; court: string | null
          date_of_notice: string | null; next_deadline: string | null; next_deadline_label: string | null
          our_counsel: string | null; opposing_counsel: string | null
          insurance_policy_id: string | null; claim_number: string | null
          adjuster_name: string | null; adjuster_email: string | null; adjuster_phone: string | null
          demand_amount: number | null; settlement_amount: number | null; resolved_at: string | null
          notes: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['litigation_cases']['Row']> & { title: string }
        Update: Partial<Database['public']['Tables']['litigation_cases']['Row']>
        Relationships: [
          { foreignKeyName: 'litigation_cases_property_id_fkey'; columns: ['property_id']; isOneToOne: false; referencedRelation: 'properties'; referencedColumns: ['id'] },
          { foreignKeyName: 'litigation_cases_insurance_policy_id_fkey'; columns: ['insurance_policy_id']; isOneToOne: false; referencedRelation: 'insurance_policies'; referencedColumns: ['id'] }
        ]
      }
      litigation_updates: {
        Row: { id: string; case_id: string; body: string; created_by: string | null; created_at: string }
        Insert: Partial<Database['public']['Tables']['litigation_updates']['Row']> & { case_id: string; body: string }
        Update: Partial<Database['public']['Tables']['litigation_updates']['Row']>
        Relationships: [{ foreignKeyName: 'litigation_updates_case_id_fkey'; columns: ['case_id']; isOneToOne: false; referencedRelation: 'litigation_cases'; referencedColumns: ['id'] }]
      }
      site_visit_notes: {
        Row: { id: string; property_id: string; visit_date: string; scope: string; body: string; created_by: string | null; created_at: string; updated_at: string }
        Insert: Partial<Database['public']['Tables']['site_visit_notes']['Row']> & { property_id: string; visit_date: string; scope: string; body: string }
        Update: Partial<Database['public']['Tables']['site_visit_notes']['Row']>
        Relationships: [{ foreignKeyName: 'site_visit_notes_property_id_fkey'; columns: ['property_id']; isOneToOne: false; referencedRelation: 'properties'; referencedColumns: ['id'] }]
      }
      capex_bid_notes: {
        Row: { id: string; bid_id: string; body: string; created_by: string | null; created_at: string }
        Insert: Partial<Database['public']['Tables']['capex_bid_notes']['Row']> & { bid_id: string; body: string }
        Update: Partial<Database['public']['Tables']['capex_bid_notes']['Row']>
        Relationships: [{ foreignKeyName: 'capex_bid_notes_bid_id_fkey'; columns: ['bid_id']; isOneToOne: false; referencedRelation: 'capex_bids'; referencedColumns: ['id'] }]
      }
      capex_photos: {
        Row: { id: string; project_id: string; file_path: string; file_name: string | null; caption: string | null; sort_order: number; created_by: string | null; created_at: string }
        Insert: Partial<Database['public']['Tables']['capex_photos']['Row']> & { project_id: string; file_path: string }
        Update: Partial<Database['public']['Tables']['capex_photos']['Row']>
        Relationships: [{ foreignKeyName: 'capex_photos_project_id_fkey'; columns: ['project_id']; isOneToOne: false; referencedRelation: 'capex_projects'; referencedColumns: ['id'] }]
      }
      renewal_cycles: {
        Row: { id: string; property_id: string; expiration_month: string; due_date: string; offer_received_at: string | null; approved_at: string | null; partner_approved_at: string | null; source: 'email' | 'sheet'; source_url: string | null; notes: string | null; chase_task_id: string | null; renewal_rate: number | null; created_at: string; updated_at: string }
        Insert: Partial<Database['public']['Tables']['renewal_cycles']['Row']> & { property_id: string; expiration_month: string; due_date: string }
        Update: Partial<Database['public']['Tables']['renewal_cycles']['Row']>
        Relationships: [{ foreignKeyName: 'renewal_cycles_property_id_fkey'; columns: ['property_id']; isOneToOne: false; referencedRelation: 'properties'; referencedColumns: ['id'] }]
      }
      renewal_settings: {
        Row: { property_id: string; enabled: boolean; lead_days: number; requires_partner_approval: boolean; partner_label: string | null; source: 'email' | 'sheet'; source_url: string | null; created_at: string; updated_at: string }
        Insert: Partial<Database['public']['Tables']['renewal_settings']['Row']> & { property_id: string }
        Update: Partial<Database['public']['Tables']['renewal_settings']['Row']>
        Relationships: [{ foreignKeyName: 'renewal_settings_property_id_fkey'; columns: ['property_id']; isOneToOne: true; referencedRelation: 'properties'; referencedColumns: ['id'] }]
      }
      pm_metrics: {
        Row: { id: string; property_id: string; period_month: string; occupancy_pct: number | null; leased_pct: number | null; delinquency_pct: number | null; delinquency_amount: number | null; noi_actual: number | null; noi_budget: number | null; gross_revenue_actual: number | null; gross_revenue_budget: number | null; work_orders_opened: number | null; work_orders_closed: number | null; avg_days_to_close: number | null; new_leases: number | null; renewals: number | null; move_ins: number | null; move_outs: number | null; response_time_hrs: number | null; notes: string | null; entered_by: string | null; created_at: string; updated_at: string }
        Insert: Partial<Database['public']['Tables']['pm_metrics']['Row']> & { property_id: string; period_month: string }
        Update: Partial<Database['public']['Tables']['pm_metrics']['Row']>
        Relationships: []
      }
      documents: {
        Row: { id: string; property_id: string | null; category: string; title: string; file_path: string; file_name: string | null; file_size_bytes: number | null; mime_type: string | null; expiration_date: string | null; notice_days: number | null; tags: string[]; uploaded_by: string | null; created_at: string }
        Insert: Partial<Database['public']['Tables']['documents']['Row']> & { title: string; file_path: string; category: string }
        Update: Partial<Database['public']['Tables']['documents']['Row']>
        Relationships: []
      }
      insurance_policies: {
        Row: { id: string; property_id: string | null; covered_property_ids: string[] | null; policy_type: string; carrier: string; policy_number: string | null; agent_name: string | null; agent_phone: string | null; agent_email: string | null; broker_agency: string | null; per_occurrence: number | null; aggregate_limit: number | null; building_coverage: number | null; liability_coverage: number | null; loss_of_rents: number | null; deductible: number | null; additional_coverages: string | null; annual_premium: number | null; payment_freq: string | null; effective_date: string | null; expiry_date: string; renewal_notice_date: string | null; auto_renewal: boolean | null; coi_file_path: string | null; coi_file_name: string | null; certificate_holder: string | null; mortgagee: string | null; notes: string | null; status: 'active' | 'expired' | 'cancelled' | 'archived'; superseded_by: string | null; superseded_at: string | null; created_at: string; updated_at: string }
        Insert: Partial<Database['public']['Tables']['insurance_policies']['Row']> & { carrier: string; policy_type: string; expiry_date: string }
        Update: Partial<Database['public']['Tables']['insurance_policies']['Row']>
        Relationships: [{ foreignKeyName: 'insurance_policies_property_id_fkey'; columns: ['property_id']; isOneToOne: false; referencedRelation: 'properties'; referencedColumns: ['id'] }]
      }
      insurance_claims: {
        Row: { id: string; property_id: string | null; policy_id: string | null; claim_id: string | null; claim_type: string; status: string; unit_number: string | null; description: string | null; date_of_loss: string | null; date_reported: string | null; date_closed: string | null; amount_claimed: number | null; amount_approved: number | null; amount_paid: number | null; adjuster_name: string | null; adjuster_phone: string | null; adjuster_email: string | null; next_action: string | null; follow_up_date: string | null; priority: string; notes: string | null; created_at: string; updated_at: string }
        Insert: Partial<Database['public']['Tables']['insurance_claims']['Row']> & { claim_type: string }
        Update: Partial<Database['public']['Tables']['insurance_claims']['Row']>
        Relationships: [
          { foreignKeyName: 'insurance_claims_property_id_fkey'; columns: ['property_id']; isOneToOne: false; referencedRelation: 'properties'; referencedColumns: ['id'] },
          { foreignKeyName: 'insurance_claims_policy_id_fkey'; columns: ['policy_id']; isOneToOne: false; referencedRelation: 'insurance_policies'; referencedColumns: ['id'] }
        ]
      }
      inspections: {
        Row: { id: string; property_id: string; template_id: string | null; inspected_by: string | null; inspection_date: string; inspection_type: 'site_visit' | 'annual'; unit_number: string | null; area: string | null; status: 'draft' | 'submitted' | 'report_sent'; overall_rating: number | null; report_file_path: string | null; report_sent_at: string | null; photo_sheet_path: string | null; photo_sheet_paths: string[] | null; notes: string | null; created_at: string }
        Insert: Partial<Database['public']['Tables']['inspections']['Row']> & { property_id: string }
        Update: Partial<Database['public']['Tables']['inspections']['Row']>
        Relationships: []
      }
      inspection_items: {
        Row: { id: string; inspection_id: string; section_name: string; unit_number: string | null; item_label: string; rating: number | null; condition: string | null; notes: string | null; requires_action: boolean; action_priority: string | null; photo_paths: string[]; task_id: string | null; disposition: 'open' | 'watch' | 'flagged' | 'task' | 'capex' | 'accepted' | 'resolved' | 'confirm'; disposition_note: string | null; disposition_at: string | null; communicated_at: string | null; capex_project_id: string | null; carried_from_item_id: string | null; watch_count: number; created_at: string }
        Insert: Partial<Database['public']['Tables']['inspection_items']['Row']> & { inspection_id: string; section_name: string; item_label: string }
        Update: Partial<Database['public']['Tables']['inspection_items']['Row']>
        Relationships: []
      }
      contracts: {
        Row: {
          id: string; property_id: string | null; covered_property_ids: string[] | null; title: string; vendor_name: string; contract_type: string
          vendor_contact_name: string | null; vendor_contact_email: string | null; vendor_contact_phone: string | null
          account_number: string | null; agreement_number: string | null
          execution_date: string | null; commencement_date: string | null; expiration_date: string | null
          auto_renews: boolean | null; renewal_term_months: number | null
          cancel_notice_days: number | null; cancel_deadline: string | null; cancel_method: string | null
          monthly_cost: number | null; annual_cost: number | null; rate_escalation: string | null
          revenue_share_pct: number | null; revenue_share_details: string | null
          service_description: string | null; equipment_details: string | null; service_frequency: string | null
          service_line_items: string | null; per_service_cost: number | null; surcharges: string | null
          early_termination_terms: string | null; container_details: string | null; pickup_schedule: string | null
          inspection_frequency: string | null; coverage_scope: string | null; response_time_sla: string | null
          emergency_call_fee: number | null; file_path: string | null; file_name: string | null
          status: string; superseded_by: string | null; superseded_at: string | null; notes: string | null
          created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['contracts']['Row']> & { title: string; vendor_name: string; contract_type: string }
        Update: Partial<Database['public']['Tables']['contracts']['Row']>
        Relationships: [{ foreignKeyName: 'contracts_property_id_fkey'; columns: ['property_id']; isOneToOne: false; referencedRelation: 'properties'; referencedColumns: ['id'] }]
      }
      property_pca_items: {
        Row: { id: string; property_id: string; category: string; label: string; value: string | null; detail: string | null; est_cost: number | null; rul_years: number | null; sort_order: number; created_at: string }
        Insert: Partial<Database['public']['Tables']['property_pca_items']['Row']> & { property_id: string; category: string; label: string }
        Update: Partial<Database['public']['Tables']['property_pca_items']['Row']>
        Relationships: []
      }
      calls: {
        Row: { id: string; pmc_id: string | null; title: string; call_date: string; source: 'paste' | 'email' | 'gemini'; external_id: string | null; transcript: string | null; summary: string | null; status: 'draft' | 'processed'; created_by: string | null; created_at: string; updated_at: string; series_id: string | null; meeting_at: string | null; attendees: Json; notes_url: string | null; recap_status: 'none' | 'drafted' | 'sent' | 'skipped'; recap_draft_id: string | null; recap_draft_url: string | null; search_tsv: string | null; notes_md: string | null; source_doc_id: string | null; transcript_kind: 'gemini_notes' | 'transcript' | 'paste' }
        Insert: Partial<Database['public']['Tables']['calls']['Row']>
        Update: Partial<Database['public']['Tables']['calls']['Row']>
        Relationships: [
          { foreignKeyName: 'calls_pmc_id_fkey'; columns: ['pmc_id']; isOneToOne: false; referencedRelation: 'pmcs'; referencedColumns: ['id'] },
          { foreignKeyName: 'calls_series_id_fkey'; columns: ['series_id']; isOneToOne: false; referencedRelation: 'call_series'; referencedColumns: ['id'] },
        ]
      }
      call_items: {
        Row: { id: string; call_id: string; kind: 'action' | 'update' | 'issue' | 'decision'; property_id: string | null; description: string; owner: string | null; owner_name: string | null; task_id: string | null; matched_task_id: string | null; due_hint: string | null; resolved: boolean; sort_order: number; created_at: string }
        Insert: Partial<Database['public']['Tables']['call_items']['Row']> & { call_id: string; kind: 'action' | 'update' | 'issue' | 'decision'; description: string }
        Update: Partial<Database['public']['Tables']['call_items']['Row']>
        Relationships: [{ foreignKeyName: 'call_items_call_id_fkey'; columns: ['call_id']; isOneToOne: false; referencedRelation: 'calls'; referencedColumns: ['id'] }]
      }
      call_series: {
        // Recurring meeting definition (0021): matched by lowercased title
        // prefix; carries the PMC + covered properties for auto-assignment.
        Row: { id: string; key: string; display_name: string; pmc_id: string | null; property_ids: string[]; default_recipients: string[]; always_cc: string[]; cadence_days: number; active: boolean; created_at: string; default_property_id: string | null; recap_auto: boolean; recap_carryover: boolean }
        Insert: Partial<Database['public']['Tables']['call_series']['Row']> & { key: string; display_name: string }
        Update: Partial<Database['public']['Tables']['call_series']['Row']>
        Relationships: [{ foreignKeyName: 'call_series_pmc_id_fkey'; columns: ['pmc_id']; isOneToOne: false; referencedRelation: 'pmcs'; referencedColumns: ['id'] }]
      }
      call_rollups: {
        // Running summary per series (0021): upserted after each call.
        Row: { series_id: string; summary: string; open_items: Json; recent_decisions: Json; call_ids: string[]; updated_at: string }
        Insert: Partial<Database['public']['Tables']['call_rollups']['Row']> & { series_id: string }
        Update: Partial<Database['public']['Tables']['call_rollups']['Row']>
        Relationships: [{ foreignKeyName: 'call_rollups_series_id_fkey'; columns: ['series_id']; isOneToOne: true; referencedRelation: 'call_series'; referencedColumns: ['id'] }]
      }
      call_property_rollups: {
        // Per-property running summary for multi-property series (0025).
        Row: { series_id: string; property_id: string; summary: string; open_items: Json; updated_at: string }
        Insert: Partial<Database['public']['Tables']['call_property_rollups']['Row']> & { series_id: string; property_id: string }
        Update: Partial<Database['public']['Tables']['call_property_rollups']['Row']>
        Relationships: []
      }
      call_agendas: {
        Row: { id: string; series_id: string; for_date: string | null; body: string; based_on_call_id: string | null; status: 'draft' | 'final'; created_at: string }
        Insert: Partial<Database['public']['Tables']['call_agendas']['Row']> & { series_id: string; body: string }
        Update: Partial<Database['public']['Tables']['call_agendas']['Row']>
        Relationships: [{ foreignKeyName: 'call_agendas_series_id_fkey'; columns: ['series_id']; isOneToOne: false; referencedRelation: 'call_series'; referencedColumns: ['id'] }]
      }
      alert_settings: {
        // Obligations-engine overrides (0007): property_id NULL = global
        // default for the key. Keys/value shapes documented in the migration
        // and parsed defensively in lib/tasks/seasonal.ts.
        Row: { id: string; property_id: string | null; setting_key: string; value: Json; updated_at: string }
        Insert: Partial<Database['public']['Tables']['alert_settings']['Row']> & { setting_key: string; value: Json }
        Update: Partial<Database['public']['Tables']['alert_settings']['Row']>
        Relationships: [{ foreignKeyName: 'alert_settings_property_id_fkey'; columns: ['property_id']; isOneToOne: false; referencedRelation: 'properties'; referencedColumns: ['id'] }]
      }
      property_permits: {
        Row: { id: string; property_id: string; permit_no: string; permit_type: string | null; subtype: string | null; description: string | null; status: string | null; issued_date: string | null; expiration_date: string | null; address: string | null; source: string | null; notes: string | null; created_at: string }
        Insert: Partial<Database['public']['Tables']['property_permits']['Row']> & { property_id: string; permit_no: string }
        Update: Partial<Database['public']['Tables']['property_permits']['Row']>
        Relationships: [{ foreignKeyName: 'property_permits_property_id_fkey'; columns: ['property_id']; isOneToOne: false; referencedRelation: 'properties'; referencedColumns: ['id'] }]
      }
      // ── Acquisitions (0031) ──────────────────────────────────
      deals: {
        Row: {
          id: string; name: string
          stage: 'new' | 'screening' | 'underwriting' | 'offer' | 'under_contract' | 'closed' | 'passed' | 'lost'
          address: string | null; city: string | null; state: string | null; zip: string | null; market: string | null
          units: number | null; year_built: number | null; asking_price: number | null; price_per_unit: number | null
          town_population: number | null
          source: 'broker_listing' | 'off_market' | 'digest' | 'hud_list' | 'inbound' | 'referral' | 'other'
          listing_url: string | null; broker_id: string | null; owner_id: string | null
          next_step: string | null; next_step_date: string | null; offers_due_date: string | null
          pass_reason: string | null; pass_note: string | null
          buy_box_fit: 'fit' | 'near' | 'miss' | 'unknown'; screen: Json | null
          property_id: string | null; external_id: string | null; notes: string | null
          stage_changed_at: string; last_activity_at: string | null
          year2_coc: number | null; going_in_cap: number | null; equity_required: number | null; equity_target: number | null
          psa_date: string | null; dd_end_date: string | null; financing_deadline: string | null
          hard_date: string | null; closing_date: string | null; earnest_money: number | null; closed_price: number | null
          thesis: string | null; business_plan: string | null; risks: string | null; hold_years: number | null
          max_price: number | null; first_seen_at: string | null; looked_at: string | null; watch_until: string | null
          address_key: string | null
          created_by: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Omit<Database['public']['Tables']['deals']['Row'], 'price_per_unit' | 'address_key'>> & { name: string }
        Update: Partial<Omit<Database['public']['Tables']['deals']['Row'], 'price_per_unit' | 'address_key'>>
        Relationships: [
          { foreignKeyName: 'deals_broker_id_fkey'; columns: ['broker_id']; isOneToOne: false; referencedRelation: 'crm_contacts'; referencedColumns: ['id'] },
          { foreignKeyName: 'deals_property_id_fkey'; columns: ['property_id']; isOneToOne: false; referencedRelation: 'properties'; referencedColumns: ['id'] },
        ]
      }
      crm_organizations: {
        Row: {
          id: string; name: string
          kind: 'brokerage' | 'investment_firm' | 'family_office' | 'institution' | 'lender' | 'law_firm' | 'property_manager' | 'other'
          website: string | null; notes: string | null
          created_by: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['crm_organizations']['Row']> & { name: string }
        Update: Partial<Database['public']['Tables']['crm_organizations']['Row']>
        Relationships: []
      }
      crm_contacts: {
        Row: {
          id: string; full_name: string; organization_id: string | null; title: string | null
          email: string | null; phone: string | null
          types: ('broker' | 'investor' | 'equity_partner' | 'lender' | 'seller' | 'attorney' | 'vendor' | 'other')[]
          markets: string[]
          relationship: 'new' | 'warm' | 'active' | 'cold'; on_buyer_list: boolean
          notes: string | null; last_contact_at: string | null
          cadence_days: number | null
          created_by: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['crm_contacts']['Row']> & { full_name: string }
        Update: Partial<Database['public']['Tables']['crm_contacts']['Row']>
        Relationships: [{ foreignKeyName: 'crm_contacts_organization_id_fkey'; columns: ['organization_id']; isOneToOne: false; referencedRelation: 'crm_organizations'; referencedColumns: ['id'] }]
      }
      deal_contacts: {
        Row: {
          id: string; deal_id: string; contact_id: string
          role: DealContactRole
          commitment: number | null
          commitment_status: 'interested' | 'soft_circled' | 'committed' | 'funded' | 'declined' | null
          entity_name: string | null; follow_up_date: string | null; funded_on: string | null
          notes: string | null; created_by: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['deal_contacts']['Row']> & { deal_id: string; contact_id: string }
        Update: Partial<Database['public']['Tables']['deal_contacts']['Row']>
        Relationships: [
          { foreignKeyName: 'deal_contacts_deal_id_fkey'; columns: ['deal_id']; isOneToOne: false; referencedRelation: 'deals'; referencedColumns: ['id'] },
          { foreignKeyName: 'deal_contacts_contact_id_fkey'; columns: ['contact_id']; isOneToOne: false; referencedRelation: 'crm_contacts'; referencedColumns: ['id'] },
        ]
      }
      deal_stage_history: {
        Row: { id: string; deal_id: string; from_stage: string | null; to_stage: string; changed_by: string | null; changed_at: string }
        Insert: never
        Update: never
        Relationships: [{ foreignKeyName: 'deal_stage_history_deal_id_fkey'; columns: ['deal_id']; isOneToOne: false; referencedRelation: 'deals'; referencedColumns: ['id'] }]
      }
      crm_activities: {
        Row: {
          id: string; deal_id: string | null; contact_id: string | null
          kind: 'email' | 'call' | 'meeting' | 'tour' | 'text' | 'note' | 'om_received' | 'loi_sent'
          direction: 'in' | 'out' | null; occurred_at: string
          subject: string | null; body: string | null
          source: 'manual' | 'gmail' | 'calendar' | 'digest' | 'automation'
          external_id: string | null; created_by: string | null; created_at: string
        }
        Insert: Partial<Database['public']['Tables']['crm_activities']['Row']>
        Update: Partial<Database['public']['Tables']['crm_activities']['Row']>
        Relationships: [
          { foreignKeyName: 'crm_activities_deal_id_fkey'; columns: ['deal_id']; isOneToOne: false; referencedRelation: 'deals'; referencedColumns: ['id'] },
          { foreignKeyName: 'crm_activities_contact_id_fkey'; columns: ['contact_id']; isOneToOne: false; referencedRelation: 'crm_contacts'; referencedColumns: ['id'] },
        ]
      }
      deal_offers: {
        Row: {
          id: string; deal_id: string; offer_date: string; price: number
          earnest_money: number | null; dd_days: number | null; close_days: number | null; terms: string | null
          status: 'draft' | 'sent' | 'countered' | 'accepted' | 'rejected' | 'withdrawn'
          loi_terms: Json; sent_at: string | null
          notes: string | null; created_by: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['deal_offers']['Row']> & { deal_id: string; price: number }
        Update: Partial<Database['public']['Tables']['deal_offers']['Row']>
        Relationships: [{ foreignKeyName: 'deal_offers_deal_id_fkey'; columns: ['deal_id']; isOneToOne: false; referencedRelation: 'deals'; referencedColumns: ['id'] }]
      }
      acq_buy_boxes: {
        Row: {
          id: string; name: string; markets: string[]; states: string[]
          min_units: number | null; max_price_per_unit: number | null; min_town_population: number | null
          min_year2_coc: number | null
          active: boolean; notes: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['acq_buy_boxes']['Row']> & { name: string }
        Update: Partial<Database['public']['Tables']['acq_buy_boxes']['Row']>
        Relationships: []
      }
      acq_settings: {
        Row: { key: string; value: Json; updated_by: string | null; updated_at: string }
        Insert: Partial<Database['public']['Tables']['acq_settings']['Row']> & { key: string }
        Update: Partial<Database['public']['Tables']['acq_settings']['Row']>
        Relationships: []
      }
      deal_underwritings: {
        Row: {
          id: string; deal_id: string; kind: 'quick' | 'full' | 'ic' | 'broker'; label: string | null
          inputs: Json; outputs: Json
          purchase_price: number | null; noi_y1: number | null; noi_y2: number | null
          year2_coc: number | null; going_in_cap: number | null; dscr: number | null; equity_required: number | null
          irr: number | null; equity_multiple: number | null; model_url: string | null
          is_current: boolean; notes: string | null
          status: 'draft' | 'reviewed'; source: 'manual' | 'documents'
          reviewed_by: string | null; reviewed_at: string | null
          created_by: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['deal_underwritings']['Row']> & { deal_id: string }
        Update: Partial<Database['public']['Tables']['deal_underwritings']['Row']>
        Relationships: [{ foreignKeyName: 'deal_underwritings_deal_id_fkey'; columns: ['deal_id']; isOneToOne: false; referencedRelation: 'deals'; referencedColumns: ['id'] }]
      }
      deal_ic_reviews: {
        Row: {
          id: string; deal_id: string; review_date: string
          decision: 'approved' | 'approved_with_conditions' | 'revise' | 'declined'
          max_price: number | null; conditions: string | null; memo_url: string | null; notes: string | null
          created_by: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['deal_ic_reviews']['Row']> & { deal_id: string; decision: Database['public']['Tables']['deal_ic_reviews']['Row']['decision'] }
        Update: Partial<Database['public']['Tables']['deal_ic_reviews']['Row']>
        Relationships: [{ foreignKeyName: 'deal_ic_reviews_deal_id_fkey'; columns: ['deal_id']; isOneToOne: false; referencedRelation: 'deals'; referencedColumns: ['id'] }]
      }
      deal_loan_quotes: {
        Row: {
          id: string; deal_id: string; lender_contact_id: string | null; lender_name: string | null
          loan_type: 'agency' | 'bank' | 'credit_union' | 'life_co' | 'debt_fund' | 'bridge' | 'seller' | 'other'
          loan_amount: number | null; ltv_pct: number | null; rate_pct: number | null
          rate_type: 'fixed' | 'floating' | null
          io_months: number | null; amort_years: number | null; term_years: number | null
          dscr_min: number | null; fees_pct: number | null; prepay: string | null; recourse: string | null
          status: 'indicative' | 'term_sheet' | 'selected' | 'declined'
          quoted_on: string; notes: string | null
          created_by: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['deal_loan_quotes']['Row']> & { deal_id: string }
        Update: Partial<Database['public']['Tables']['deal_loan_quotes']['Row']>
        Relationships: [
          { foreignKeyName: 'deal_loan_quotes_deal_id_fkey'; columns: ['deal_id']; isOneToOne: false; referencedRelation: 'deals'; referencedColumns: ['id'] },
          { foreignKeyName: 'deal_loan_quotes_lender_contact_id_fkey'; columns: ['lender_contact_id']; isOneToOne: false; referencedRelation: 'crm_contacts'; referencedColumns: ['id'] },
        ]
      }
      deal_checklist_items: {
        Row: {
          id: string; deal_id: string
          category: 'dd' | 'financing' | 'legal' | 'equity' | 'closing' | 'handoff' | 'other'
          title: string; due_date: string | null; owner_id: string | null
          done_at: string | null; done_by: string | null; notes: string | null
          sort_order: number; template_key: string | null
          phase: 'pre_psa' | 'dd_physical' | 'dd_financial' | 'closing' | 'post_close' | null
          section: string | null
          status: 'open' | 'in_progress' | 'blocked' | 'done' | 'na'
          contact_id: string | null; vendor: string | null; cost: number | null; needs_vendor: boolean
          created_by: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['deal_checklist_items']['Row']> & { deal_id: string; title: string }
        Update: Partial<Database['public']['Tables']['deal_checklist_items']['Row']>
        Relationships: [{ foreignKeyName: 'deal_checklist_items_deal_id_fkey'; columns: ['deal_id']; isOneToOne: false; referencedRelation: 'deals'; referencedColumns: ['id'] }]
      }
      acq_events: {
        Row: {
          id: number; event_type: string; deal_id: string | null; contact_id: string | null
          payload: Json; actor_id: string | null; created_at: string
          processed_at: string | null; processed_by: string | null
        }
        Insert: Partial<Database['public']['Tables']['acq_events']['Row']> & { event_type: string }
        Update: Partial<Database['public']['Tables']['acq_events']['Row']>
        Relationships: []
      }
      deal_documents: {
        // Deal room (0034). file_path is in the private c2-documents bucket.
        Row: {
          id: string; deal_id: string
          doc_type: 'om' | 'rent_roll' | 't12' | 'financials' | 'loi' | 'psa' | 'amendment' | 'appraisal' | 'pca' | 'environmental' | 'title' | 'survey' | 'insurance' | 'loan' | 'operating_agreement' | 'ic_memo' | 'photos' | 'other'
          title: string; file_path: string | null; url: string | null; as_of: string | null
          status: 'requested' | 'received' | 'reviewed'; notes: string | null
          created_by: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['deal_documents']['Row']> & { deal_id: string; title: string }
        Update: Partial<Database['public']['Tables']['deal_documents']['Row']>
        Relationships: [{ foreignKeyName: 'deal_documents_deal_id_fkey'; columns: ['deal_id']; isOneToOne: false; referencedRelation: 'deals'; referencedColumns: ['id'] }]
      }
      deal_comps: {
        Row: {
          id: string; deal_id: string; kind: 'sale' | 'rent'; name: string; address: string | null
          distance_mi: number | null; units: number | null; year_built: number | null
          sale_date: string | null; sale_price: number | null; cap_rate: number | null
          avg_rent: number | null; avg_sf: number | null; occupancy: number | null
          source: string | null; notes: string | null
          created_by: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['deal_comps']['Row']> & { deal_id: string; kind: 'sale' | 'rent'; name: string }
        Update: Partial<Database['public']['Tables']['deal_comps']['Row']>
        Relationships: [{ foreignKeyName: 'deal_comps_deal_id_fkey'; columns: ['deal_id']; isOneToOne: false; referencedRelation: 'deals'; referencedColumns: ['id'] }]
      }
      deal_sources: {
        Row: {
          id: string; deal_id: string
          source: 'broker_listing' | 'off_market' | 'digest' | 'hud_list' | 'inbound' | 'referral' | 'other'
          broker_id: string | null; received_at: string; subject: string | null; listing_url: string | null
          asking_price: number | null; external_id: string | null; notes: string | null
          created_by: string | null; created_at: string
        }
        Insert: Partial<Database['public']['Tables']['deal_sources']['Row']> & { deal_id: string }
        Update: Partial<Database['public']['Tables']['deal_sources']['Row']>
        Relationships: [
          { foreignKeyName: 'deal_sources_deal_id_fkey'; columns: ['deal_id']; isOneToOne: false; referencedRelation: 'deals'; referencedColumns: ['id'] },
          { foreignKeyName: 'deal_sources_broker_id_fkey'; columns: ['broker_id']; isOneToOne: false; referencedRelation: 'crm_contacts'; referencedColumns: ['id'] },
        ]
      }
      deal_requests: {
        // Seller document request list (0036), Exhibit A of the LOI.
        Row: {
          id: string; deal_id: string
          grp: 'title_legal' | 'operations' | 'physical' | 'general'; item: string
          status: 'open' | 'requested' | 'partial' | 'received' | 'na'
          requested_at: string | null; received_at: string | null; follow_up_at: string | null
          document_id: string | null; notes: string | null; sort_order: number; template_key: string | null
          created_by: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['deal_requests']['Row']> & { deal_id: string; item: string }
        Update: Partial<Database['public']['Tables']['deal_requests']['Row']>
        Relationships: [{ foreignKeyName: 'deal_requests_deal_id_fkey'; columns: ['deal_id']; isOneToOne: false; referencedRelation: 'deals'; referencedColumns: ['id'] }]
      }
      deal_questions: {
        Row: {
          id: string; deal_id: string
          kind: 'broker' | 'onsite' | 'seller' | 'lender' | 'other'; question: string
          asked_of: string | null; asked_at: string | null; answer: string | null; answered_at: string | null
          impact: 'low' | 'medium' | 'high'
          status: 'open' | 'asked' | 'answered' | 'verified' | 'dropped'
          created_by: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['deal_questions']['Row']> & { deal_id: string; question: string }
        Update: Partial<Database['public']['Tables']['deal_questions']['Row']>
        Relationships: [
          { foreignKeyName: 'deal_questions_deal_id_fkey'; columns: ['deal_id']; isOneToOne: false; referencedRelation: 'deals'; referencedColumns: ['id'] },
          { foreignKeyName: 'deal_questions_asked_of_fkey'; columns: ['asked_of']; isOneToOne: false; referencedRelation: 'crm_contacts'; referencedColumns: ['id'] },
        ]
      }
      deal_deposits: {
        Row: {
          id: string; deal_id: string; label: string; amount: number | null
          due_date: string | null; paid_at: string | null; refundable_until: string | null
          holder: string | null; notes: string | null
          created_by: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['deal_deposits']['Row']> & { deal_id: string; label: string }
        Update: Partial<Database['public']['Tables']['deal_deposits']['Row']>
        Relationships: [{ foreignKeyName: 'deal_deposits_deal_id_fkey'; columns: ['deal_id']; isOneToOne: false; referencedRelation: 'deals'; referencedColumns: ['id'] }]
      }
      deal_pursuit_costs: {
        Row: {
          id: string; deal_id: string
          category: 'third_party' | 'legal' | 'lender' | 'travel' | 'deposit_fee' | 'other'
          item: string; vendor: string | null; budget: number | null; incurred: number | null
          ordered_at: string | null; due_at: string | null; received_at: string | null; notes: string | null
          created_by: string | null; created_at: string; updated_at: string
        }
        Insert: Partial<Database['public']['Tables']['deal_pursuit_costs']['Row']> & { deal_id: string; item: string }
        Update: Partial<Database['public']['Tables']['deal_pursuit_costs']['Row']>
        Relationships: [{ foreignKeyName: 'deal_pursuit_costs_deal_id_fkey'; columns: ['deal_id']; isOneToOne: false; referencedRelation: 'deals'; referencedColumns: ['id'] }]
      }
      property_codes: {
        // Access codes (0032). The code itself lives in Supabase Vault and is
        // never selectable; read it only through reveal_property_code. Rows
        // are written only through the *_property_code functions.
        Row: { id: string; property_id: string; code_type: string; location: string; notes: string | null; code_changed_on: string | null; created_at: string; created_by: string | null; updated_at: string; updated_by: string | null }
        Insert: never
        Update: never
        Relationships: [{ foreignKeyName: 'property_codes_property_id_fkey'; columns: ['property_id']; isOneToOne: false; referencedRelation: 'properties'; referencedColumns: ['id'] }]
      }
      property_code_access_log: {
        Row: { id: number; code_id: string; property_id: string; code_label: string; action: string; actor: string | null; at: string }
        Insert: never
        Update: never
        Relationships: [{ foreignKeyName: 'property_code_access_log_property_id_fkey'; columns: ['property_id']; isOneToOne: false; referencedRelation: 'properties'; referencedColumns: ['id'] }]
      }
    }
    Views: {
      insurance_claims_view: { Row: Database['public']['Tables']['insurance_claims']['Row'] & { outstanding_balance: number | null; days_open: number | null }; Relationships: [] }
    }
    Functions: {
      current_user_role: { Args: Record<never, never>; Returns: string }
      create_expiration_tasks: { Args: Record<never, never>; Returns: Json }
      archive_property: { Args: { p_property_id: string; p_reason?: string | null }; Returns: Record<string, unknown> }
      unarchive_property: { Args: { p_property_id: string; p_status?: string }; Returns: Record<string, unknown> }
      acq_hand_off_deal: { Args: { p_deal_id: string }; Returns: string }
      acq_ready_for_loi: { Args: { p_deal: string }; Returns: boolean }
      acq_find_deals: { Args: { p_address: string | null; p_city: string | null; p_name: string | null }; Returns: { id: string; name: string; stage: string; city: string | null; units: number | null; asking_price: number | null; matched_on: 'address' | 'name' }[] }
      add_property_code: { Args: { p_property_id: string; p_code_type: string; p_location: string; p_code: string; p_notes?: string | null; p_code_changed_on?: string | null }; Returns: string }
      update_property_code: { Args: { p_id: string; p_code_type: string; p_location: string; p_notes: string | null; p_code_changed_on: string | null; p_new_code?: string | null }; Returns: undefined }
      reveal_property_code: { Args: { p_id: string }; Returns: string }
      delete_property_code: { Args: { p_id: string }; Returns: undefined }
      search_calls: { Args: { q: string; p_series?: string | null; lim?: number }; Returns: { call_id: string; series_id: string | null; title: string; call_date: string; rank: number; snippet: string }[] }
    }
    Enums: Record<never, never>
  }
}

// Convenience aliases
export type Pmc = Database['public']['Tables']['pmcs']['Row']
export type Property = Database['public']['Tables']['properties']['Row']
export type UserProfile = Database['public']['Tables']['user_profiles']['Row']
export type Contact = Database['public']['Tables']['contacts']['Row']
export type Task = Database['public']['Tables']['tasks']['Row']
export type TaskComment = Database['public']['Tables']['task_comments']['Row']
export type TaskView = Database['public']['Tables']['task_views']['Row']
export type Project = Database['public']['Tables']['projects']['Row']
export type CapexProject = Database['public']['Tables']['capex_projects']['Row']
export type CapexLineItem = Database['public']['Tables']['capex_line_items']['Row']
export type CapexBid = Database['public']['Tables']['capex_bids']['Row']
export type CapexBidNote = Database['public']['Tables']['capex_bid_notes']['Row']
export type LitigationCase = Database['public']['Tables']['litigation_cases']['Row']
export type LitigationUpdate = Database['public']['Tables']['litigation_updates']['Row']
export type CapexPhoto = Database['public']['Tables']['capex_photos']['Row']
export type RenewalCycle = Database['public']['Tables']['renewal_cycles']['Row']
export type RenewalSetting = Database['public']['Tables']['renewal_settings']['Row']
export type PmMetric = Database['public']['Tables']['pm_metrics']['Row']
export type Document = Database['public']['Tables']['documents']['Row']
export type InsurancePolicy = Database['public']['Tables']['insurance_policies']['Row']
export type InsuranceClaim = Database['public']['Tables']['insurance_claims']['Row']
export type Inspection = Database['public']['Tables']['inspections']['Row']
export type InspectionItem = Database['public']['Tables']['inspection_items']['Row']
export type Contract = Database['public']['Tables']['contracts']['Row']
export type PropertyPcaItem = Database['public']['Tables']['property_pca_items']['Row']
export type PropertyPermit = Database['public']['Tables']['property_permits']['Row']
export type Call = Database['public']['Tables']['calls']['Row']
export type CallItem = Database['public']['Tables']['call_items']['Row']
export type CallSeries = Database['public']['Tables']['call_series']['Row']
export type CallRollup = Database['public']['Tables']['call_rollups']['Row']
export type CallAgenda = Database['public']['Tables']['call_agendas']['Row']
export type AlertSetting = Database['public']['Tables']['alert_settings']['Row']
export type SiteVisitNote = Database['public']['Tables']['site_visit_notes']['Row']
export type Deal = Database['public']['Tables']['deals']['Row']
export type CrmOrganization = Database['public']['Tables']['crm_organizations']['Row']
export type CrmContact = Database['public']['Tables']['crm_contacts']['Row']
export type DealContact = Database['public']['Tables']['deal_contacts']['Row']
export type DealStageHistory = Database['public']['Tables']['deal_stage_history']['Row']
export type CrmActivity = Database['public']['Tables']['crm_activities']['Row']
export type DealOffer = Database['public']['Tables']['deal_offers']['Row']
export type AcqBuyBox = Database['public']['Tables']['acq_buy_boxes']['Row']
export type AcqEvent = Database['public']['Tables']['acq_events']['Row']
export type AcqSetting = Database['public']['Tables']['acq_settings']['Row']
export type DealUnderwriting = Database['public']['Tables']['deal_underwritings']['Row']
export type DealIcReview = Database['public']['Tables']['deal_ic_reviews']['Row']
export type DealLoanQuote = Database['public']['Tables']['deal_loan_quotes']['Row']
export type DealChecklistItem = Database['public']['Tables']['deal_checklist_items']['Row']
export type DealDocument = Database['public']['Tables']['deal_documents']['Row']
export type DealComp = Database['public']['Tables']['deal_comps']['Row']
export type DealSourceRow = Database['public']['Tables']['deal_sources']['Row']
export type DealRequest = Database['public']['Tables']['deal_requests']['Row']
export type DealQuestion = Database['public']['Tables']['deal_questions']['Row']
export type DealDeposit = Database['public']['Tables']['deal_deposits']['Row']
export type DealPursuitCost = Database['public']['Tables']['deal_pursuit_costs']['Row']
export type DealContactRole =
  | 'listing_broker' | 'buyer_broker' | 'seller' | 'equity_partner' | 'investor' | 'lender' | 'attorney'
  | 'buyer_attorney' | 'seller_attorney' | 'lender_attorney' | 'title' | 'escrow' | 'insurance'
  | 'property_manager' | 'inspector' | 'appraiser' | 'surveyor' | 'environmental' | 'tax' | 'other'
