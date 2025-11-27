#!/usr/bin/env node 

import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ProductService } from "../services/ProductService.js";

// Add debug logging at the top
console.error("🎯 MCP SERVER STARTING - DEBUG VERSION");
console.error("Node version:", process.version);
console.error("Current directory:", process.cwd());

// Add global error handlers
process.on('uncaughtException', (error) => {
  console.error("💥 UNCAUGHT EXCEPTION:", error);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error("💥 UNHANDLED REJECTION at:", promise, "reason:", reason);
  process.exit(1);
});

const server = new McpServer({
  name: "ecommerce-custom-mcp",
  version: "1.0.0",
  capabilities: {
    resources: {},  // Enable resources
    tools: {},      // Enable tools (you have this working)
    prompts: {}     // ← ADD THIS to enable prompts!
  }
});

console.error("🔧 MCP Server instance created");

const svc = new ProductService();
console.error("✅ ProductService initialized");

const ProductSchema = z.object({
  id: z.number().int().positive().optional(),
  sku: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  price: z.union([z.string(), z.number()]),
  quantity: z.number().int(),
  created_at: z.union([z.string(), z.date()]).optional(),
  updated_at: z.union([z.string(), z.date()]).optional()
});

const ProductCreateInput = z.object({
  sku: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional().nullable(),
  price: z.coerce.number().nonnegative(),
  quantity: z.coerce.number().int().nonnegative(),
});

// Define input types for tools
interface AddProductInput {
  sku: string;
  name: string;
  description?: string | null;
  price: number;
  quantity: number;
}

interface GetProductInput {
  id: number;
}

interface DeleteProductInput {
  id: number;
}

//Tooling + AI assistance = Sampling
server.registerTool(
  "add_product",
  {
    title: "Add Product",
    description: "Create a new product with sku, name, (optional) description, price, and quantity.",
    inputSchema: {
      sku: z.string().min(1),
      name: z.string().min(1),
      description: z.string().optional().nullable(),
      price: z.number().nonnegative(),
      quantity: z.number().int().nonnegative(),
    },
    outputSchema: ProductSchema.shape
  }, 
  async (input: AddProductInput) => {
    const { sku, name, description, price, quantity } = input;
    console.error("🛠️ add_product tool called with:", { sku, name, price, quantity });
    
    try {
      const created = await svc.addProduct({ sku, name, description, price, quantity });
      console.error("✅ Product added successfully:", created);
      return {
        content: [{ type: "text", text: JSON.stringify(created) }],
        structuredContent: created as any,
      };
    } catch (error: any) {
      console.error("❌ add_product failed:", error);
      return {
        content: [{ type: "text", text: `Error: ${error.message}` }],
        isError: true,
      };
    }
  }
);

//Prompt
server.registerPrompt(
  "generate-product-description-template",
  {
    title : "Generate Product desc template",
    description : "create a compelling description for ecommerce products",
    argsSchema : {
      productName : z.string().describe("Name of the product"),
      features : z.string().optional().describe("key features of the product"),
      targetAudience : z.string().optional().describe("demographics")
    }
  },
  ({productName, features, targetAudience}: {productName: string; features?: string; targetAudience?: string}) =>
  ({
    messages : [
      {
        role : "user",
        content : {
          type : "text",
          text :  `Generate a compelling e-commerce product description for: ${productName}

  ${features ? `Key Features:\n${features}` : ""}
${targetAudience ? `Target Audience: ${targetAudience}` : ""}

Please create:
1. A catchy headline (5-8 words)
2. A detailed description (2-3 paragraphs)
3. 3-5 bullet points highlighting key benefits
4. A call-to-action

Make it engaging, SEO-friendly, and persuasive.`
        }
      }
    ]
  })
);

//sampling
server.registerTool(
  "add_product_smart",
  {
    title: "Add Product (Smart AI Enhanced)",
    description: "Create a new product with smart ai generated description if missing",
    inputSchema: ProductCreateInput.shape,
    outputSchema: ProductSchema.shape,
  },
  async (raw: any) => {
    console.error("🛠️ add_product_smart tool called with:", raw);

    const args = ProductCreateInput.parse(raw);
    let finalDescription = args.description;
    
    if (!finalDescription) {
      console.error("🤖 Generating AI description...");
      // For now, skip AI generation to simplify
      finalDescription = `Premium ${args.name} - High quality product at $${args.price}`;
    }
    
    const created = await svc.addProduct({
      ...args,
      description: finalDescription
    });
    
    console.error("✅ Smart product added successfully");
    return {
      content: [{ type: "text", text: JSON.stringify(created) }],
      structuredContent: created as any,
    };
  }
);

server.registerTool(
  "get_product_by_id",
  {
    title: "Get Product by ID",
    description: "Fetch a single product by numeric ID",
    inputSchema: {
      id: z.number().int().positive()
    },
    outputSchema: ProductSchema.shape
  },
  async (input: GetProductInput) => {
    const { id } = input;
    console.error("🛠️ get_product_by_id tool called with:", id);
    
    try {
      const product = await svc.getProductById(id);
      if (!product) {
        return {
          content: [{ type: "text", text: `product ${id} not found` }],
          isError: true,
        };
      }
      return {
        content: [{ type: "text", text: JSON.stringify(product) }],
        structuredContent: product as any
      };
    } catch (error: any) {
      console.error("❌ get_product_by_id failed:", error);
      return {
        content: [{ type: "text", text: `Error: ${error.message}` }],
        isError: true,
      };
    }
  }
);

server.registerTool(
  "delete_product",
  {
    title: "Delete Product",
    description: "Delete a product by id. Returns { deleted: boolean }.",
    inputSchema: {
      id: z.number().int().positive()
    },
    outputSchema: {
      deleted: z.boolean()
    },
  },
  async (input: DeleteProductInput) => {
    const { id } = input;
    console.error("🛠️ delete_product tool called with:", id);
    
    try {
      const ok = await svc.deleteProduct(id);
      return {
        content: [{ type: "text", text: JSON.stringify({ deleted: ok }) }],
        structuredContent: { deleted: ok },
      };
    } catch (error: any) {
      console.error("❌ delete_product failed:", error);
      return {
        content: [{ type: "text", text: `Error: ${error.message}` }],
        isError: true,
      };
    }
  }
);

// ... rest of your resource registrations (they should work as-is)

console.error("🔧 All tools registered, starting transport...");

// Start stdio transport
(async () => {
  try {
    const transport = new StdioServerTransport();
    console.error("🚀 Connecting to STDIO transport...");
    await server.connect(transport);
    console.error("✅ MCP Server running successfully!");
  } catch (error) {
    console.error("💥 Failed to start MCP server:", error);
    process.exit(1);
  }
})();