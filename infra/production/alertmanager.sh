#!/bin/sh
# Runs in the `alertmanager` container of `./sceneai monitoring`: writes its settings from
# .env.production, then starts it. Alerts go to the owner's address through Resend, the service
# that also sends the site's own email. Port 2587, because many hosting companies block 25, 465 and 587.
set -eu
umask 077
printf '%s' "$RESEND_API_KEY" > /tmp/mail-key
cat > /tmp/alertmanager.yml << END
global:
  smtp_smarthost: smtp.resend.com:2587
  smtp_from: '$MAIL_FROM'
  smtp_auth_username: resend
  smtp_auth_password_file: /tmp/mail-key
route:
  receiver: owner
  group_by: [alertname]
  group_wait: 30s
  group_interval: 5m
  # Told again while it lasts: once a day, and every two hours when the site is in trouble.
  repeat_interval: 24h
  routes:
    - matchers: [alertname="Test"]
      receiver: test
      group_by: ['...']
      group_wait: 0s
    - matchers: [severity="page"]
      receiver: owner
      repeat_interval: 2h
receivers:
  - name: owner
    email_configs:
      - to: '$SCENEAI_CONTACT_EMAIL'
        send_resolved: true
        headers:
          Subject: '[$SCENEAI_DOMAIN] {{ if eq .Status "resolved" }}Solved: {{ end }}{{ (index .Alerts 0).Annotations.summary }}{{ if gt (len .Alerts) 1 }} (and more){{ end }}'
        html: ''
        text: |
          {{ range .Alerts }}{{ if eq .Status "resolved" }}Solved: {{ end }}{{ .Annotations.summary }}
          {{ .Annotations.description }}
          Since {{ .StartsAt.UTC.Format "2 January 15:04" }} UTC{{ if eq .Status "resolved" }}, until {{ .EndsAt.UTC.Format "2 January 15:04" }} UTC{{ end }}. ({{ .Labels.alertname }})

          {{ end }}On the server, "./sceneai status" shows what is running, and
          "./sceneai logs worker" (or api, web, proxy, backup) the last messages.
  - name: test
    email_configs:
      - to: '$SCENEAI_CONTACT_EMAIL'
        send_resolved: false
        headers:
          Subject: '[$SCENEAI_DOMAIN] {{ (index .Alerts 0).Annotations.summary }}'
        html: ''
        text: '{{ (index .Alerts 0).Annotations.description }}'
END
exec /bin/alertmanager "$@"
