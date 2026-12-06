package com.kmsautotraders.app.data

import com.google.gson.Gson
import com.google.gson.GsonBuilder
import com.google.gson.JsonDeserializer
import com.google.gson.JsonObject
import com.google.gson.reflect.TypeToken
import com.kmsautotraders.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

object ApiClient {
    private val lenientDoubleDeserializer = JsonDeserializer { json, _, _ ->
        if (json == null || json.isJsonNull) {
            0.0
        } else if (json.isJsonPrimitive) {
            val prim = json.asJsonPrimitive
            when {
                prim.isNumber -> prim.asDouble.let { if (it.isFinite()) it else 0.0 }
                prim.isString -> {
                    val cleaned = prim.asString
                        .replace("₹", "")
                        .replace(",", "")
                        .trim()
                    cleaned.toDoubleOrNull()?.let { if (it.isFinite()) it else 0.0 } ?: 0.0
                }
                else -> 0.0
            }
        } else {
            0.0
        }
    }

    private val lenientIntDeserializer = JsonDeserializer { json, _, _ ->
        if (json == null || json.isJsonNull) {
            0
        } else if (json.isJsonPrimitive) {
            val prim = json.asJsonPrimitive
            when {
                prim.isNumber -> prim.asDouble.toInt()
                prim.isString -> {
                    val cleaned = prim.asString
                        .replace(",", "")
                        .trim()
                    cleaned.toDoubleOrNull()?.toInt() ?: 0
                }
                else -> 0
            }
        } else {
            0
        }
    }

    private val gson: Gson = GsonBuilder()
        .registerTypeAdapter(Double::class.java, lenientDoubleDeserializer)
        .registerTypeAdapter(java.lang.Double::class.java, lenientDoubleDeserializer)
        .registerTypeAdapter(Int::class.java, lenientIntDeserializer)
        .registerTypeAdapter(Integer::class.java, lenientIntDeserializer)
        .create()

    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    // In-memory session token (never persisted in plaintext logs or exported files)
    @Volatile
    var currentSession: UserSession? = null
        private set

    fun clearSession() {
        currentSession = null
    }

    private suspend fun postAction(payload: Map<String, Any?>): JsonObject = withContext(Dispatchers.IO) {
        val url = BuildConfig.APPS_SCRIPT_URL
        require(url.startsWith("https://script.google.com/")) {
            "Configure APPS_SCRIPT_URL in local.properties before running."
        }
        val bodyMap = payload.toMutableMap()
        currentSession?.token?.let { bodyMap.putIfAbsent("token", it) }

        val req = Request.Builder()
            .url(url)
            .post(gson.toJson(bodyMap).toRequestBody(jsonMedia))
            .build()

        client.newCall(req).execute().use { resp ->
            val raw = resp.body?.string() ?: "{}"
            val json = gson.fromJson(raw, JsonObject::class.java)
            val isOk = json != null && (
                (json.has("ok") && json.get("ok").asBoolean) ||
                    (json.has("success") && json.get("success").asBoolean)
                )
            if (!isOk) {
                val msg = json?.get("error")?.takeIf { !it.isJsonNull }?.asString
                    ?: "Server error (${resp.code})"
                throw IllegalStateException(msg)
            }
            json!!
        }
    }

    suspend fun isOwnerConfigured(): Boolean {
        val json = postAction(mapOf("action" to "authStatus"))
        return json.get("ownerConfigured")?.takeIf { !it.isJsonNull }?.asBoolean ?: false
    }

    suspend fun claimOwner(username: String, fullName: String, phone: String, password: String): UserSession {
        val json = postAction(
            mapOf(
                "action" to "claimOwner",
                "username" to username,
                "fullName" to fullName,
                "phone" to phone,
                "password" to password
            )
        )
        return parseSession(json)
    }

    suspend fun login(username: String, password: String, expectedRole: String): UserSession {
        val json = postAction(
            mapOf(
                "action" to "login",
                "username" to username,
                "password" to password,
                "expectedRole" to expectedRole
            )
        )
        return parseSession(json)
    }

    private fun parseSession(json: JsonObject): UserSession {
        val token = json.get("token").asString
        val userObj = json.getAsJsonObject("user")
        val session = UserSession(
            token = token,
            userId = userObj.get("userId").asString,
            username = userObj.get("username").asString,
            fullName = userObj.get("fullName").asString,
            role = userObj.get("role").asString
        )
        currentSession = session
        return session
    }

    suspend fun getCustomerProducts(query: String = "", category: String = "all"): List<CustomerProduct> {
        val json = postAction(mapOf("action" to "getCustomerProducts", "query" to query, "category" to category))
        val arr = json.getAsJsonArray("products") ?: return emptyList()
        val type = object : TypeToken<List<CustomerProduct>>() {}.type
        return gson.fromJson(arr, type) ?: emptyList()
    }

    suspend fun getMechanicProducts(query: String = "", category: String = "all"): List<MechanicProduct> {
        val json = postAction(mapOf("action" to "getMechanicProducts", "query" to query, "category" to category))
        val arr = json.getAsJsonArray("products") ?: return emptyList()
        val type = object : TypeToken<List<MechanicProduct>>() {}.type
        return gson.fromJson(arr, type) ?: emptyList()
    }

    suspend fun getOwnerDashboard(): Pair<DashboardSummary, List<OwnerProduct>> {
        val json = postAction(mapOf("action" to "getOwnerDashboard"))
        val summary = gson.fromJson(json.getAsJsonObject("summary"), DashboardSummary::class.java) ?: DashboardSummary()
        val arr = json.getAsJsonArray("lowStockProducts")
        val type = object : TypeToken<List<OwnerProduct>>() {}.type
        val lowStock: List<OwnerProduct> = if (arr != null) gson.fromJson(arr, type) ?: emptyList() else emptyList()
        return summary to lowStock
    }

    suspend fun getOwnerProducts(): List<OwnerProduct> {
        val json = postAction(mapOf("action" to "getOwnerProducts"))
        val arr = json.getAsJsonArray("products") ?: return emptyList()
        val type = object : TypeToken<List<OwnerProduct>>() {}.type
        return gson.fromJson(arr, type) ?: emptyList()
    }

    suspend fun saveProduct(product: OwnerProduct): OwnerProduct {
        val json = postAction(mapOf("action" to "saveProduct", "product" to product))
        val savedObj = json.getAsJsonObject("product")
        return if (savedObj != null) {
            gson.fromJson(savedObj, OwnerProduct::class.java) ?: product
        } else {
            product
        }
    }

    suspend fun uploadProductImage(fileName: String, mimeType: String, imageBase64: String): String {
        val json = postAction(
            mapOf(
                "action" to "uploadProductImage",
                "fileName" to fileName,
                "mimeType" to mimeType,
                "imageBase64" to imageBase64
            )
        )
        return json.get("imageUrl").asString
    }

    suspend fun deleteProduct(productId: String) {
        postAction(mapOf("action" to "deleteProduct", "productId" to productId))
    }

    suspend fun recordPurchase(
        productId: String,
        quantity: Int,
        purchasePrice: Double,
        supplierName: String,
        invoiceNo: String,
        notes: String = ""
    ) {
        postAction(
            mapOf(
                "action" to "recordPurchase",
                "productId" to productId,
                "quantity" to quantity,
                "purchasePrice" to purchasePrice,
                "supplierName" to supplierName,
                "invoiceNo" to invoiceNo,
                "notes" to notes
            )
        )
    }

    suspend fun recordSale(
        buyerType: String,
        buyerName: String,
        paymentMode: String,
        items: List<SaleLineInput>
    ) {
        postAction(
            mapOf(
                "action" to "recordSale",
                "buyerType" to buyerType,
                "buyerName" to buyerName,
                "paymentMode" to paymentMode,
                "items" to items
            )
        )
    }

    suspend fun getPurchases(): List<PurchaseRecord> {
        val json = postAction(mapOf("action" to "getPurchases"))
        val arr = json.getAsJsonArray("purchases") ?: return emptyList()
        val type = object : TypeToken<List<PurchaseRecord>>() {}.type
        return gson.fromJson(arr, type) ?: emptyList()
    }

    suspend fun getSales(): List<SaleRecord> {
        val json = postAction(mapOf("action" to "getSales"))
        val arr = json.getAsJsonArray("sales") ?: return emptyList()
        val type = object : TypeToken<List<SaleRecord>>() {}.type
        return gson.fromJson(arr, type) ?: emptyList()
    }

    suspend fun getStockMovements(): List<StockMovement> {
        val json = postAction(mapOf("action" to "getStockMovements"))
        val arr = json.getAsJsonArray("movements") ?: return emptyList()
        val type = object : TypeToken<List<StockMovement>>() {}.type
        return gson.fromJson(arr, type) ?: emptyList()
    }

    suspend fun getUsers(): List<AppUser> {
        val json = postAction(mapOf("action" to "getUsers"))
        val arr = json.getAsJsonArray("users") ?: return emptyList()
        val type = object : TypeToken<List<AppUser>>() {}.type
        return gson.fromJson(arr, type) ?: emptyList()
    }

    suspend fun createMechanic(username: String, fullName: String, phone: String, password: String) {
        postAction(
            mapOf(
                "action" to "saveUser",
                "username" to username,
                "fullName" to fullName,
                "phone" to phone,
                "password" to password,
                "role" to "MECHANIC"
            )
        )
    }
}
