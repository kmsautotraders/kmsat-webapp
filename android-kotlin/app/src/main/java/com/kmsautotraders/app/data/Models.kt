package com.kmsautotraders.app.data

data class UserSession(
    val token: String,
    val userId: String,
    val username: String,
    val fullName: String,
    val role: String
)

data class CustomerProduct(
    val productId: String,
    val productName: String,
    val sku: String,
    val category: String,
    val mrp: Double,
    val retailPrice: Double,
    val availableQty: Int,
    val availabilityStatus: String,
    val imageUrl: String = ""
)

data class MechanicProduct(
    val productId: String,
    val productName: String,
    val sku: String,
    val category: String,
    val mrp: Double,
    val mechanicPrice: Double,
    val currentStock: Int,
    val availabilityStatus: String,
    val imageUrl: String = ""
)

data class OwnerProduct(
    val Product_ID: String = "",
    val Product_Name: String = "",
    val SKU: String = "",
    val Category: String = "",
    val MRP: Double = 0.0,
    val Retail_Price: Double = 0.0,
    val Mechanic_Price: Double = 0.0,
    val Purchase_Price: Double = 0.0,
    val Current_Stock: Int = 0,
    val Minimum_Stock: Int = 5,
    val Status: String = "ACTIVE",
    val Image_URL: String = ""
)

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
    val Purchase_ID: String,
    val Date: String,
    val Supplier_Name: String,
    val Invoice_No: String,
    val Product_ID: String,
    val Product_Name: String,
    val SKU: String,
    val Quantity: Int,
    val Purchase_Price: Double,
    val Total_Amount: Double
)

data class SaleRecord(
    val Sale_ID: String,
    val Date: String,
    val Invoice_No: String,
    val Buyer_Type: String,
    val Buyer_Name: String,
    val Total_Amount: Double,
    val Payment_Mode: String
)

data class StockMovement(
    val Movement_ID: String,
    val Date: String,
    val Product_ID: String,
    val Product_Name: String,
    val SKU: String,
    val Movement_Type: String,
    val Reference_ID: String,
    val Qty_Change: Int,
    val Stock_Before: Int,
    val Stock_After: Int,
    val Notes: String
)

data class AppUser(
    val User_ID: String,
    val Username: String,
    val Full_Name: String,
    val Phone: String,
    val Role: String,
    val Active: String
)
