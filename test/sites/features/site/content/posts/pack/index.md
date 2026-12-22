---
title: Pack
weight: 9
images: [a.png]
---
Start {{< box "one" 2 true >}} inline.

{{< box "alone" >}}

{{< named a="x y" b=3 >}}

{{< outer >}}
In *outer* {{< inner k=1 >}} and {{% md %}}
{{< /outer >}}

{{% md %}}

{{% wrap %}}
Some **bold** text

- list
{{% /wrap %}}

{{</* box "shown" */>}} [link]({{< relref "p1" >}}) [abs]({{< ref "/posts/p2.md#h2" >}})

{{< figure src="p.png" alt="An image" caption="A *caption*" title="T" >}}

{{< details summary="More *here*" open=true >}}
Inside **it**
{{< /details >}}

{{< param color >}} {{< store >}}{{< store >}}

## Head

In a list:

- {{< box "h" >}}
