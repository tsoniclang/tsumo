../markdown/commonmark-0.31.2.json comes from https://spec.commonmark.org/0.31.2/spec.json
(CommonMark Spec by John MacFarlane, CC BY-SA 4.0). src/markdown/html/entities.ts has the
names of https://html.spec.whatwg.org/entities.json.

../template/numbers.json has what html/template of Go 1.27.1 prints for `{{ number }}`, and
null where it refuses the number.

../template/templates.json has templates with the output of Hugo 0.172.4, and under `refused`
templates that Hugo refuses.
