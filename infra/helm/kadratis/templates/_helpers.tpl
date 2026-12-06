{{- define "kadratis.fullname" -}}
{{- if contains .Chart.Name .Release.Name -}}
{{- .Release.Name | trunc 50 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name .Chart.Name | trunc 50 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{- define "kadratis.secretName" -}}
{{- .Values.existingSecret | default (printf "%s-env" (include "kadratis.fullname" .)) -}}
{{- end -}}

{{/* Labels of a component: include "kadratis.labels" (list . "api") */}}
{{- define "kadratis.selectorLabels" -}}
{{- $root := index . 0 -}}
app.kubernetes.io/name: {{ $root.Chart.Name }}
app.kubernetes.io/instance: {{ $root.Release.Name }}
app.kubernetes.io/component: {{ index . 1 }}
{{- end -}}

{{- define "kadratis.labels" -}}
{{- $root := index . 0 -}}
{{ include "kadratis.selectorLabels" . }}
app.kubernetes.io/version: {{ $root.Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ $root.Release.Service }}
helm.sh/chart: {{ printf "%s-%s" $root.Chart.Name $root.Chart.Version }}
{{- end -}}

{{- define "kadratis.apiImage" -}}
{{- printf "%s:%s" .Values.image.api.repository (.Values.image.api.tag | default .Chart.AppVersion) -}}
{{- end -}}

{{/* The environment of the API and of the migration step: the required settings, then the free table. */}}
{{- define "kadratis.env" -}}
{{- range $name, $value := .Values.config }}
- name: {{ $name }}
  value: {{ required (printf "config.%s is required" $name) $value | toString | quote }}
{{- end }}
{{- range $name, $value := .Values.env }}
- name: {{ $name }}
  value: {{ $value | toString | quote }}
{{- end }}
{{- end -}}

{{/* Pod and container security of every container of the chart: include "kadratis.podSecurity" 1000 */}}
{{- define "kadratis.podSecurity" -}}
automountServiceAccountToken: false
securityContext:
  runAsNonRoot: true
  runAsUser: {{ . }}
  runAsGroup: {{ . }}
  seccompProfile:
    type: RuntimeDefault
{{- end -}}

{{- define "kadratis.containerSecurity" -}}
securityContext:
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
  capabilities:
    drop: [ALL]
volumeMounts:
  - name: tmp
    mountPath: /tmp
{{- end -}}

{{- define "kadratis.tmpVolume" -}}
volumes:
  - name: tmp
    emptyDir:
      sizeLimit: 1Gi
{{- end -}}
