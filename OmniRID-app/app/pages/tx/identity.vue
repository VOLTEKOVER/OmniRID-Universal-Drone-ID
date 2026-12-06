<script setup lang="ts">
import type { ConfigSection } from '~/components/device/ConfigPage.vue'
import {
  CLASSIFICATION_TYPES, ID_TYPES, SELF_ID_DESC_TYPES, UA_CATEGORIES, UA_CLASSES, UA_TYPES,
  OPTIONS, hasFlag, setFlag,
  validateConfig as validateDeviceConfig, detectChip
} from '~/config/device'
import type { DeviceConfig, Issue } from '~/config/device'
import { useDeviceProfile } from '~/composables/useDeviceProfile'

const { target } = useDeviceProfile()

const loadedOptions = ref(0)

const coords = ['operator_lat', 'operator_lon', 'operator_alt'] as const

const idTypeOptions = ID_TYPES.map(t => ({ label: t.label, value: String(t.value) }))
const uaTypeOptions = UA_TYPES.map(t => ({ label: t.label, value: String(t.value) }))
const idType2Options = [{ label: 'None', value: '0' }, ...idTypeOptions]
const uaType2Options = UA_TYPES.map(t => ({ label: t.label, value: String(t.value) }))
const selfIdDescOptions = SELF_ID_DESC_TYPES.map(t => ({ label: t.label, value: String(t.value) }))
const classificationOptions = CLASSIFICATION_TYPES.map(t => ({ label: t.label, value: String(t.value) }))
const categoryOptions = UA_CATEGORIES.map(t => ({ label: t.label, value: String(t.value) }))
const classOptions = UA_CLASSES.map(t => ({ label: t.label, value: String(t.value) }))

const sections = computed<ConfigSection[]>(() => [{
  title: 'Aircraft identity',
  description: 'The main Basic ID block broadcast by every transmission.',
  fields: [
    { name: 'uas_id', label: 'UAS ID', type: 'text', value: '', placeholder: 'e.g. 3D3A1234567890ABCD', maxlength: 20, description: 'Serial Number (ANSI/CTA-2063), CAA registration or UUID depending on ID type.' },
    { name: 'id_type', label: 'ID type', type: 'select', value: '1', options: idTypeOptions },
    { name: 'ua_type', label: 'UA type', type: 'select', value: '1', options: uaTypeOptions, description: 'Receivers reject a UA type of None.' }
  ]
}, {
  title: 'Operator identity',
  description: 'Used by regions that require an operator registration number.',
  fields: [
    { name: 'operator_id', label: 'Operator ID', type: 'text', value: '', maxlength: 20, placeholder: 'Typically the national registration number' },
    { name: 'self_id_text', label: 'Self-ID text', type: 'text', value: '', maxlength: 23, description: 'Free text up to 23 ASCII characters.' },
    { name: 'self_id_desc_type', label: 'Self-ID description type', type: 'select', value: '0', options: selfIdDescOptions, description: 'Meaning of the Self-ID text: plain text, emergency or extended status.' },
    { name: 'operator_lat', label: 'Operator latitude', type: 'number', value: 0, stepper: true, step: 0.0001, description: 'Leave 0/0 to broadcast the drone position instead.' },
    { name: 'operator_lon', label: 'Operator longitude', type: 'number', value: 0, stepper: true, step: 0.0001 },
    { name: 'operator_alt', label: 'Operator altitude (m)', type: 'number', value: 0, stepper: true, step: 1 }
  ]
}, {
  title: 'EU classification and operating area',
  description: 'Optional System message fields defined by ASTM F3411-22a. They are broadcast with the position and operator data.',
  fields: [
    { name: 'classification_type', label: 'Classification region', type: 'select', value: '0', options: classificationOptions, description: 'Select European Union to enable the EASA category and class fields.' },
    { name: 'ua_category', label: 'UA category', type: 'select', value: '0', options: categoryOptions, description: 'EASA operating category (Open, Specific, Certified).' },
    { name: 'ua_class', label: 'UA class', type: 'select', value: '0', options: classOptions, description: 'EASA class mark C0-C6, when applicable.' },
    { name: 'area_count', label: 'Area count', type: 'number', value: 0, stepper: true, step: 1, description: 'Number of aircraft in the group or formation (ASTM default 1; 0 = not specified).' },
    { name: 'area_radius', label: 'Area radius (m)', type: 'number', value: 0, stepper: true, step: 1, description: 'Radius of the operating area, 0-2550 m. Leave 0 to omit the area.' },
    { name: 'area_ceiling', label: 'Area ceiling (m)', type: 'number', value: 0, stepper: true, step: 1, description: 'Upper bound of the operating volume, relative to the takeoff point.' },
    { name: 'area_floor', label: 'Area floor (m)', type: 'number', value: 0, stepper: true, step: 1, description: 'Lower bound of the operating volume, relative to the takeoff point.' }
  ]
}, {
  title: 'Second Basic ID',
  description: 'Optional second identity block, for example a session ID while carrying a different equipment.',
  fields: [
    { name: 'uas_id_2', label: 'UAS ID 2', type: 'text', value: '', maxlength: 20 },
    { name: 'id_type_2', label: 'ID type 2', type: 'select', value: '0', options: idType2Options },
    { name: 'ua_type_2', label: 'UA type 2', type: 'select', value: '0', options: uaType2Options }
  ]
}, {
  title: 'Identity storage & readiness',
  description: 'Control how the identity is stored and whether transmission waits for it to be complete.',
  fields: [
    { name: 'opt_no_save_basic_id', label: 'Don\'t save Basic ID to NVS', type: 'toggle', value: false, description: 'Keep the Basic ID in RAM only; the identity must be re-applied on every boot.' },
    { name: 'opt_identity_gate', label: 'Identity ready gate', type: 'toggle', value: false, description: 'Refuse to transmit while the identity fields are incomplete.' }
  ]
}])

const mapPayload = (state: Record<string, unknown>): Record<string, unknown> => ({
  uas_id: String(state.uas_id ?? ''),
  uas_id_2: String(state.uas_id_2 ?? ''),
  operator_id: String(state.operator_id ?? ''),
  self_id_text: String(state.self_id_text ?? ''),
  self_id_desc_type: Number(state.self_id_desc_type ?? 0),
  classification_type: Number(state.classification_type ?? 0),
  ua_category: Number(state.ua_category ?? 0),
  ua_class: Number(state.ua_class ?? 0),
  area_count: Number(state.area_count ?? 0),
  area_radius: Number(state.area_radius ?? 0),
  area_ceiling: Number(state.area_ceiling ?? 0),
  area_floor: Number(state.area_floor ?? 0),
  operator_lat: Number(state.operator_lat ?? 0),
  operator_lon: Number(state.operator_lon ?? 0),
  operator_alt: Number(state.operator_alt ?? 0),
  id_type: Number(state.id_type ?? 1),
  id_type_2: Number(state.id_type_2 ?? 0),
  ua_type: Number(state.ua_type ?? 1),
  ua_type_2: Number(state.ua_type_2 ?? 0),
  options: setFlag(
    setFlag(loadedOptions.value, OPTIONS.noSaveBasicId, !!state.opt_no_save_basic_id),
    OPTIONS.identityGate,
    !!state.opt_identity_gate
  )
})

const applyLoaded = (cfg: Record<string, unknown>, set: (key: string, value: unknown) => void) => {
  set('uas_id', String(cfg.uas_id ?? ''))
  set('uas_id_2', String(cfg.uas_id_2 ?? ''))
  set('operator_id', String(cfg.operator_id ?? ''))
  set('self_id_text', String(cfg.self_id_text ?? ''))
  for (const key of coords) set(key, Number(cfg[key] ?? 0))
  set('self_id_desc_type', String(Number(cfg.self_id_desc_type ?? 0)))
  set('classification_type', String(Number(cfg.classification_type ?? 0)))
  set('ua_category', String(Number(cfg.ua_category ?? 0)))
  set('ua_class', String(Number(cfg.ua_class ?? 0)))
  set('area_count', Number(cfg.area_count ?? 0))
  set('area_radius', Number(cfg.area_radius ?? 0))
  set('area_ceiling', Number(cfg.area_ceiling ?? 0))
  set('area_floor', Number(cfg.area_floor ?? 0))
  set('id_type', String(Number(cfg.id_type ?? 1)))
  set('id_type_2', String(Number(cfg.id_type_2 ?? 0)))
  set('ua_type', String(Number(cfg.ua_type ?? 1)))
  set('ua_type_2', String(Number(cfg.ua_type_2 ?? 0)))
  const options = Number(cfg.options ?? 0)
  loadedOptions.value = options
  set('opt_no_save_basic_id', hasFlag(options, OPTIONS.noSaveBasicId))
  set('opt_identity_gate', hasFlag(options, OPTIONS.identityGate))
}

const validate = (cfg: DeviceConfig): Issue[] => validateDeviceConfig(cfg, { chip: detectChip(target.value) })
</script>

<template>
  <DeviceConfigPage
    group="tx"
    description="Enter the UAS ID, operator details, EU classification and operating area broadcast by the drone."
    :sections="sections"
    :load="true"
    :validate-config="validate"
    :map-payload="mapPayload"
    :apply-loaded="applyLoaded"
  />
</template>
