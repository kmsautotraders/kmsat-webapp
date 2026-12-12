package com.kmsautotraders.app.data

import com.google.gson.annotations.SerializedName

data class UserSession(
    val token: String,
    val userId: String,
    val username: String,
    val fullName: String,
    val role: String
)

// Customer model strictly excludes Mechanic_Price and Purchase_Price
data class CustomerProduct(
    @SerializedName("productId", alternate = ["Product_ID", "product_id", "Product ID"])
    val productId: String = "",
    @SerializedName("productName", alternate = ["Product_Name", "product_name", "Product Name"])
    val productName: String = "",
    @SerializedName("sku", alternate = ["SKU"])
    val sku: String = "",
    @SerializedName("category", alternate = ["Category"])
    val category: String = "",
    @SerializedName("mrp", alternate = ["MRP"])
    val mrp: Double = 0.0,
    @SerializedName("retailPrice", alternate = ["Retail_Price", "retail_price", "Retail Price"])
    val retailPrice: Double = 0.0,
    @SerializedName("availableQty", alternate = ["Current_Stock", "currentStock", "available_qty"])
    val availableQty: Int = 0,
    @SerializedName("availabilityStatus", alternate = ["Stock_Availability", "availability_status"])
    val availabilityStatus: String = "In Stock",
    @SerializedName("imageUrl", alternate = ["Image_URL", "image_url", "Image URL"])
    val imageUrl: String = ""
)

// Mechanic model displays Mechanic Price and strictly excludes Purchase_Price
data class MechanicProduct(
    @SerializedName("productId", alternate = ["Product_ID", "product_id", "Product ID"])
    val productId: String = "",
    @SerializedName("productName", alternate = ["Product_Name", "product_name", "Product Name"])
    val productName: String = "",
    @SerializedName("sku", alternate = ["SKU"])
    val sku: String = "",
    @SerializedName("category", alternate = ["Category"])
    val category: String = "",
    @SerializedName("mrp", alternate = ["MRP"])
    val mrp: Double = 0.0,
    @SerializedName("retailPrice", alternate = ["Retail_Price", "retail_price", "Retail Price"])
    val retailPrice: Double = 0.0,
    @SerializedName("mechanicPrice", alternate = ["Mechanic_Price", "mechanic_price", "Mechanic Price"])
    val mechanicPrice: Double = 0.0,
    @SerializedName("mechanicPriceMissing", alternate = ["mechanic_price_missing"])
    val mechanicPriceMissing: Boolean = false,
    @SerializedName("currentStock", alternate = ["Current_Stock", "current_stock", "Current Stock"])
    val currentStock: Int = 0,
    @SerializedName("availabilityStatus", alternate = ["Stock_Availability", "availability_status"])
    val availabilityStatus: String = "In Stock",
    @SerializedName("imageUrl", alternate = ["Image_URL", "image_url", "Image URL"])
    val imageUrl: String = ""
)

data class OwnerProduct(
    @SerializedName("Product_ID", alternate = ["productId", "product_id", "Product ID"])
    val Product_ID: String = "",
    @SerializedName("Product_Name", alternate = ["productName", "product_name", "Product Name"])
    val Product_Name: String = "",
    @SerializedName("SKU", alternate = ["sku", "Sku"])
    val SKU: String = "",
    @SerializedName("Category", alternate = ["category"])
    val Category: String = "",
    @SerializedName("Brand", alternate = ["brand"])
    val Brand: String = "",
    @SerializedName("MRP", alternate = ["mrp", "Max_Retail_Price", "Max Retail Price"])
    val MRP: Double = 0.0,
    @SerializedName("Retail_Price", alternate = ["retailPrice", "retail_price", "Retail Price"])
    val Retail_Price: Double = 0.0,
    @SerializedName("Mechanic_Price", alternate = ["mechanicPrice", "mechanic_price", "Mechanic Price"])
    val Mechanic_Price: Double = 0.0,
    @SerializedName("Purchase_Price", alternate = ["purchasePrice", "purchase_price", "Purchase Price"])
    val Purchase_Price: Double = 0.0,
    @SerializedName("Current_Stock", alternate = ["currentStock", "current_stock", "Current Stock"])
    val Current_Stock: Int = 0,
    @SerializedName("Minimum_Stock", alternate = ["minimumStock", "minimum_stock", "Minimum Stock"])
    val Minimum_Stock: Int = 5,
    @SerializedName("Status", alternate = ["status"])
    val Status: String = "ACTIVE",
    @SerializedName("Image_URL", alternate = ["imageUrl", "image_url", "Image URL"])
    val Image_URL: String = ""
) {
    val productId: String get() = Product_ID
    val productName: String get() = Product_Name
    val sku: String get() = SKU
    val category: String get() = Category
    val mrp: Double get() = MRP
    val retailPrice: Double get() = Retail_Price
    val mechanicPrice: Double get() = Mechanic_Price
    val purchasePrice: Double get() = Purchase_Price
    val currentStock: Int get() = Current_Stock
    val minimumStock: Int get() = Minimum_Stock
    val imageUrl: String get() = Image_URL
}

data class DashboardSummary(
    val totalProducts: Int = 0,
    val totalUnits: Int = 0,
    val lowStockCount: Int = 0,
    val stockCostValue: Double = 0.0,
    val stockRetailValue: Double = 0.0,
    val dailySales: Double = 0.0,
    val monthlySales: Double = 0.0,
    val yearlySales: Double = 0.0,
    val totalPurchasesCount: Int = 0,
    val totalSalesCount: Int = 0
)

data class SaleLineInput(
    val productId: String,
    val quantity: Int,
    val unitPrice: Double? = null
)

data class PurchaseRecord(
    @SerializedName("Purchase_ID", alternate = ["purchaseId"])
    val Purchase_ID: String = "",
    @SerializedName("Date", alternate = ["date"])
    val Date: String = "",
    @SerializedName("Supplier_Name", alternate = ["supplierName"])
    val Supplier_Name: String = "",
    @SerializedName("Invoice_No", alternate = ["invoiceNo"])
    val Invoice_No: String = "",
    @SerializedName("Product_ID", alternate = ["productId"])
    val Product_ID: String = "",
    @SerializedName("Product_Name", alternate = ["productName"])
    val Product_Name: String = "",
    @SerializedName("SKU", alternate = ["sku"])
    val SKU: String = "",
    @SerializedName("Quantity", alternate = ["quantity"])
    val Quantity: Int = 0,
    @SerializedName("Purchase_Price", alternate = ["purchasePrice", "Purchase Price"])
    val Purchase_Price: Double = 0.0,
    @SerializedName("Total_Amount", alternate = ["totalAmount"])
    val Total_Amount: Double = 0.0
)

data class SaleRecord(
    @SerializedName("Sale_ID", alternate = ["saleId"])
    val Sale_ID: String = "",
    @SerializedName("Date", alternate = ["date"])
    val Date: String = "",
    @SerializedName("Invoice_No", alternate = ["invoiceNo"])
    val Invoice_No: String = "",
    @SerializedName("Buyer_Type", alternate = ["buyerType"])
    val Buyer_Type: String = "",
    @SerializedName("Buyer_Name", alternate = ["buyerName"])
    val Buyer_Name: String = "",
    @SerializedName("Total_Amount", alternate = ["totalAmount"])
    val Total_Amount: Double = 0.0,
    @SerializedName("Payment_Mode", alternate = ["paymentMode"])
    val Payment_Mode: String = ""
)

data class StockMovement(
    @SerializedName("Movement_ID", alternate = ["movementId"])
    val Movement_ID: String = "",
    @SerializedName("Date", alternate = ["date"])
    val Date: String = "",
    @SerializedName("Product_ID", alternate = ["productId"])
    val Product_ID: String = "",
    @SerializedName("Product_Name", alternate = ["productName"])
    val Product_Name: String = "",
    @SerializedName("SKU", alternate = ["sku"])
    val SKU: String = "",
    @SerializedName("Movement_Type", alternate = ["movementType"])
    val Movement_Type: String = "",
    @SerializedName("Reference_ID", alternate = ["referenceId"])
    val Reference_ID: String = "",
    @SerializedName("Qty_Change", alternate = ["qtyChange"])
    val Qty_Change: Int = 0,
    @SerializedName("Stock_Before", alternate = ["stockBefore"])
    val Stock_Before: Int = 0,
    @SerializedName("Stock_After", alternate = ["stockAfter"])
    val Stock_After: Int = 0,
    @SerializedName("Notes", alternate = ["notes"])
    val Notes: String = ""
)

data class AppUser(
    @SerializedName("User_ID", alternate = ["userId"])
    val User_ID: String = "",
    @SerializedName("Username", alternate = ["username"])
    val Username: String = "",
    @SerializedName("Full_Name", alternate = ["fullName"])
    val Full_Name: String = "",
    @SerializedName("Phone", alternate = ["phone"])
    val Phone: String = "",
    @SerializedName("Role", alternate = ["role"])
    val Role: String = "",
    @SerializedName("Active", alternate = ["active"])
    val Active: String = "TRUE"
)

data class UploadProductImageResult(
    val imageUrl: String = "",
    val fileName: String = "",
    val driveFileId: String = "",
    val folderName: String = "KMS_PRODUCT_IMAGES",
    val sheetUpdated: Boolean = false
)

data class OrderItemRecord(
    @SerializedName("Product_ID", alternate = ["productId", "product_id"])
    val Product_ID: String = "",
    @SerializedName("Product_Name", alternate = ["productName", "product_name"])
    val Product_Name: String = "",
    @SerializedName("SKU", alternate = ["sku"])
    val SKU: String = "",
    @SerializedName("Quantity", alternate = ["quantity", "qty"])
    val Quantity: Int = 0,
    @SerializedName("Unit_Price", alternate = ["unitPrice", "unit_price"])
    val Unit_Price: Double = 0.0,
    @SerializedName("Line_Total", alternate = ["lineTotal", "line_total"])
    val Line_Total: Double = 0.0
)

data class OrderRecord(
    @SerializedName("Order_ID", alternate = ["orderId", "order_id"])
    val Order_ID: String = "",
    @SerializedName("Order_No", alternate = ["orderNo", "order_no"])
    val Order_No: String = "",
    @SerializedName("Date", alternate = ["date"])
    val Date: String = "",
    @SerializedName("Buyer_Type", alternate = ["buyerType", "buyer_type"])
    val Buyer_Type: String = "CUSTOMER",
    @SerializedName("Buyer_Name", alternate = ["buyerName", "Customer_Name", "customerName"])
    val Buyer_Name: String = "",
    @SerializedName("Contact_Phone", alternate = ["contactPhone", "Customer_Phone", "customerPhone"])
    val Contact_Phone: String = "",
    @SerializedName("Customer_Code", alternate = ["customerCode", "customer_code"])
    val Customer_Code: String = "",
    @SerializedName("Request_Kind", alternate = ["requestKind"])
    val Request_Kind: String = "ORDER",
    @SerializedName("Search_Query", alternate = ["searchQuery"])
    val Search_Query: String = "",
    @SerializedName("Notes", alternate = ["notes"])
    val Notes: String = "",
    @SerializedName("Items_Summary", alternate = ["itemsSummary"])
    val Items_Summary: String = "",
    @SerializedName("Items", alternate = ["items"])
    val Items: List<OrderItemRecord> = emptyList(),
    @SerializedName("Total_Amount", alternate = ["totalAmount", "total_amount"])
    val Total_Amount: Double = 0.0,
    @SerializedName("Estimated_Points", alternate = ["estimatedPoints"])
    val Estimated_Points: Int = 0,
    @SerializedName("Status", alternate = ["status"])
    val Status: String = "NEW"
)
