; LABEL in segments
data segment
x1 label byte
w1 dw 1234h
x2 label word
b1 db 1,2
ends
stack segment
dw 64 dup(0)
ends
code segment
start:
mov ax, data
mov ds, ax
mov al, x1
mov ax, x2
mov ax, w1
mov bx, offset x2
mov ax, seg x2
p1 label near
call p1
p2 label far
jmp p2
mov ax, 4c00h
int 21h
ends
end start
