//go:build ignore

// Writes the protobuf replies the fake Brev server sends for instance types.
// Build inside a copy of brev-cli's go.mod. Values copied from `brev search --json`.
package main

import (
	"os"

	v1 "buf.build/gen/go/brevdev/devplane/protocolbuffers/go/devplaneapi/v1"
	"google.golang.org/protobuf/proto"
)

func main() {
	mk := func(name, provider, gpu, mem, disk, price string, flex bool) *v1.InstanceType {
		return &v1.InstanceType{
			Type: name, Provider: provider, CloudCredId: provider, Vcpu: 12, Memory: "72GiB",
			SupportedArchitectures: []string{"x86_64"},
			SupportedGpus:          []*v1.Gpu{{Count: 1, Name: gpu, Manufacturer: "NVIDIA", Memory: mem}},
			SupportedStorage:       []*v1.Storage{{Count: 1, Size: disk, Type: "ssd"}},
			BasePrice:              &v1.CurrencyAmount{Currency: "USD", Amount: price},
			CanModifyFirewallRules: flex,
		}
	}
	items := []*v1.InstanceType{
		mk("massedcompute_L40S", "shadeform", "L40S", "48GiB", "625GiB", "1.176", false),
		mk("massedcompute_H100", "shadeform", "H100", "80GiB", "1250GiB", "3.756", false),
		mk("l40s-48gb.1x", "crusoe", "L40S", "48GiB", "128GiB", "1.74", true),
	}
	g7e := mk("g7e.2xlarge", "aws", "RTXPro6000", "96GiB", "", "4.035744", true)
	g7e.SupportedStorage = []*v1.Storage{{Count: 1, Type: "ssd", MinSize: "10GiB", MaxSize: "16384GiB",
		PricePerGbHr: &v1.CurrencyAmount{Currency: "USD", Amount: "0.000164"}}}
	items = append(items, g7e)
	for name, m := range map[string]proto.Message{
		"public.bin": &v1.ListPublicInstanceTypeResponse{Items: items},
		"org.bin":    &v1.ListOrganizationAvailableInstanceTypesResponse{Items: items},
	} {
		b, err := proto.Marshal(m)
		if err != nil {
			panic(err)
		}
		if err := os.WriteFile(os.Args[1]+"/"+name, b, 0o644); err != nil {
			panic(err)
		}
	}
}
